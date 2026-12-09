// Mục đích: Backup, thử dọn schema trên bản sao và đối chiếu dữ liệu trước khi áp dụng.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const sql=require('../legacy-express/node_modules/mssql');
const config=require('../legacy-express/src/security/env');
const root=path.resolve(__dirname,'../..');
const migration = name => fs.readFileSync(path.join(root, 'database', 'migrations', name), 'utf8');
const cleanup = migration('20261203_remove_unused_schema.sql');
const refundCleanup = migration('20261209_remove_duplicate_refund_timestamp.sql');
const integrity = migration('20261203_schema_integrity.sql');
const quote=s=>'['+s.replaceAll(']',']]')+']';
const literal=s=>"N'"+s.replaceAll("'","''")+"'";
const connect=database=>new sql.ConnectionPool({...config.db,database,requestTimeout:120000}).connect();
const excluded = {
  Products: ['ParentSKU'],
  UserAddresses: ['IsVerified'],
  RefundConfirmations: ['ConfirmedAt'],
};
async function snapshot(pool){
  const rows=(await pool.request().query("SELECT t.name tbl,c.name col FROM sys.tables t JOIN sys.columns c ON c.object_id=t.object_id WHERE SCHEMA_NAME(t.schema_id)='dbo' AND t.name<>'sysdiagrams' ORDER BY t.name,c.column_id")).recordset;
  const result={};
  for(const table of [...new Set(rows.map(r=>r.tbl))]){
    const cols=rows.filter(r=>r.tbl===table&&!excluded[table]?.includes(r.col)).map(r=>r.col);
    const data=(await pool.request().query(`SELECT ${cols.map(quote).join(',')} FROM dbo.${quote(table)}${table==='AppMigrations'?" WHERE MigrationKey<>N'20261203_REMOVE_UNUSED_SCHEMA'":''}`)).recordset;
    const canonical=data.map(r=>JSON.stringify(r)).sort();
    result[table]={rows:data.length,columns:cols,sha256:createHash('sha256').update(canonical.join('\n')).digest('hex')};
  }
  return result;
}
async function dropCopy(master,name){
  assert.match(name,/^ShoegroupSchemaAudit_\d+_\d+$/);
  await master.request().batch(`IF DB_ID(${literal(name)}) IS NOT NULL BEGIN ALTER DATABASE ${quote(name)} SET SINGLE_USER WITH ROLLBACK IMMEDIATE;DROP DATABASE ${quote(name)};END`);
}
async function backupDatabase(pool){
  const dir=(await pool.request().query("SELECT CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultBackupPath')) dir")).recordset[0].dir;
  if(!dir||!path.win32.isAbsolute(dir))throw Error('SQL Server backup directory is unavailable.');
  const file=path.win32.join(dir,`${config.db.database}_before_schema_cleanup_${Date.now()}.bak`);
  await pool.request().input('file',sql.NVarChar,file).query(`BACKUP DATABASE ${quote(config.db.database)} TO DISK=@file WITH COPY_ONLY,INIT,CHECKSUM;RESTORE VERIFYONLY FROM DISK=@file WITH CHECKSUM;`);
  console.log('Verified backup:',file);
  return file;
}
async function restoreCopy(master,file){
  const name=`ShoegroupSchemaAudit_${Date.now()}_${process.pid}`;
  assert.match(name,/^ShoegroupSchemaAudit_\d+_\d+$/);
  const dirs=(await master.request().query("SELECT CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultDataPath')) dataDir,CONVERT(nvarchar(4000),SERVERPROPERTY('InstanceDefaultLogPath')) logDir")).recordset[0];
  assert.ok(path.win32.isAbsolute(dirs.dataDir)&&path.win32.isAbsolute(dirs.logDir));
  const list=(await master.request().input('file',sql.NVarChar,file).query('RESTORE FILELISTONLY FROM DISK=@file')).recordset;
  const moves=list.map((f,i)=>{
    assert.ok(['D','L'].includes(f.Type));
    const target=path.win32.join(f.Type==='L'?dirs.logDir:dirs.dataDir,`${name}_${i}${f.Type==='L'?'.ldf':'.mdf'}`);
    return `MOVE ${literal(f.LogicalName)} TO ${literal(target)}`;
  });
  await master.request().query(`RESTORE DATABASE ${quote(name)} FROM DISK=${literal(file)} WITH ${moves.join(',')},RECOVERY;`);
  return name;
}
async function expectGuard(pool,script,number,seed,reset){
  await pool.request().batch(seed);
  try { await assert.rejects(pool.request().batch(script),e=>e.number===number); }
  finally {await pool.request().batch(reset);}
}
async function applyMigrations(pool) {
  for (const script of [integrity, cleanup, refundCleanup]) await pool.request().batch(script);
}
async function rehearse(master,backup,{keep=false}={}){
  const name=await restoreCopy(master,backup);let copy;
  try {
    copy=await connect(name);const before=await snapshot(copy);
    const cols=(await copy.request().query(`
      SELECT COL_LENGTH('dbo.Products','ParentSKU') parentSku,
        COL_LENGTH('dbo.UserAddresses','IsVerified') verified,OBJECT_ID('dbo.sysdiagrams','U') diagrams,
        COL_LENGTH('dbo.RefundConfirmations','ConfirmedAt') refundTimestamp
    `)).recordset[0];
    if(cols.parentSku && before.Products.rows)await expectGuard(copy,cleanup,51002,
      "UPDATE Products SET ParentSKU='MUST-PRESERVE' WHERE ProductID=(SELECT MIN(ProductID) FROM Products)",
      "UPDATE Products SET ParentSKU='' WHERE ParentSKU='MUST-PRESERVE'");
    if(cols.verified && before.UserAddresses.rows)await expectGuard(copy,cleanup,51003,
      'UPDATE UserAddresses SET IsVerified=1 WHERE AddressID=(SELECT MIN(AddressID) FROM UserAddresses)',
      'UPDATE UserAddresses SET IsVerified=0');
    if(cols.diagrams)await expectGuard(copy,cleanup,51001,
      "INSERT dbo.sysdiagrams(name,principal_id,definition) VALUES(N'SchemaCleanupGuard',1,0x01)",
      "DELETE dbo.sysdiagrams WHERE name=N'SchemaCleanupGuard'");
    if (cols.refundTimestamp && before.RefundConfirmations.rows) {
      const row = 'WHERE TransactionID=(SELECT MIN(TransactionID) FROM dbo.RefundConfirmations)';
      await expectGuard(copy, refundCleanup, 51005,
        `UPDATE dbo.RefundConfirmations SET ConfirmedAt=DATEADD(day,1,ConfirmedAt) ${row}`,
        `UPDATE dbo.RefundConfirmations SET ConfirmedAt=DATEADD(day,-1,ConfirmedAt) ${row}`);
    }
    await applyMigrations(copy);
    assert.deepEqual(await snapshot(copy),before,'A business value changed during schema cleanup.');
    await applyMigrations(copy);
    assert.deepEqual(await snapshot(copy),before,'Replaying schema cleanup changed business data.');
    const check=await copy.request().query('DBCC CHECKDB WITH NO_INFOMSGS;DBCC CHECKCONSTRAINTS WITH ALL_CONSTRAINTS;');
    assert.equal(check.recordsets.flat().length,0);
    console.log(`PASS rehearsal: ${Object.keys(before).length} retained tables match every preserved field; safety guards, replay and DBCC passed.`);
    return {name,before};
  } catch(e){keep=false;throw e;}
  finally{if(copy)await copy.close();if(!keep)await dropCopy(master,name);}
}
async function main(){
  const apply=process.argv.includes('--apply'),run=apply||process.argv.includes('--rehearse');
  let pool,master;
  try{
    pool=await connect(config.db.database);
    if(!run){console.log('Read-only. Use --rehearse to verify a backup copy, or --apply after deploying the matching code.');return;}
    if(apply){
      const active=(await pool.request().query("SELECT COUNT(*) n FROM sys.dm_exec_sessions WHERE database_id=DB_ID() AND program_name LIKE N'%JDBC%'")).recordset[0].n;
      if(active)throw Error('Dừng Spring đang kết nối database trước khi áp dụng migration xóa schema.');
    }
    master=await connect('master');const backup=await backupDatabase(pool);
    const result=await rehearse(master,backup,{keep:process.argv.includes('--keep-copy')&&!apply});
    if(apply){
      const before=await snapshot(pool);
      await applyMigrations(pool);
      assert.deepEqual(await snapshot(pool),before,'Source business data changed; restore the verified backup before continuing.');
      const checks=await pool.request().query('DBCC CHECKDB WITH NO_INFOMSGS;DBCC CHECKCONSTRAINTS WITH ALL_CONSTRAINTS;');
      assert.equal(checks.recordsets.flat().length,0);
      console.log('PASS applied: retained business data unchanged; integrity checks passed.');
    }
    const dir=path.join(root,'tools/.work/schema-cleanup');fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'run.json'),JSON.stringify({backup,rehearsalDatabase:result.name,applied:apply,data:result.before,checkedAt:new Date().toISOString()},null,2));
  }finally{if(pool)await pool.close();if(master)await master.close();}
}
module.exports={connect,snapshot,dropCopy,backupDatabase,restoreCopy,rehearse,cleanup,integrity};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
