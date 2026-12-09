// Mục đích: Kiểm thử API thật trên bản sao đã xóa bảng/cột; không ghi DB cửa hàng.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {spawn}=require('node:child_process');
const {connect,dropCopy,backupDatabase,rehearse}=require('./schema-cleanup.cjs');
const config=require('../legacy-express/src/security/env');
const jwt=require('../legacy-express/src/security/jwt');
const root=path.resolve(__dirname,'../..'),port=5196;
let database,pool,server,startupError,log='',identity='',admin,customer,checks=[];
const rows=async text=>(await pool.request().query(text)).recordset;
const token=u=>jwt.sign({sub:u,role:u===admin?'Admin':'Customer',roleId:u===admin?1:2},'10m');
async function request(route,method='GET',body,user=admin,extra={}){
 const r=await fetch(`http://127.0.0.1:${port}/api${route}`,{method,headers:{'Content-Type':'application/json',...(user?{Authorization:'Bearer '+token(user)}:{}),'X-Catalog-Identity':identity,...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
 return {status:r.status,data:await r.json()};
}
const ok=(r,status=200)=>{assert.equal(r.status,status,JSON.stringify(r));return r.data;};
async function check(name,fn){await fn();checks.push(name);console.log(`PASS ${checks.length}: ${name}`);}
async function rejected(statement){await assert.rejects(pool.request().query(statement));}
async function main(){
 await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(port,'127.0.0.1',()=>s.close(resolve));});
 const master=await connect('master'),source=await connect(config.db.database);
 try {
  const backup=await backupDatabase(source);
  database=(await rehearse(master,backup,{keep:true})).name;
 } finally {await source.close();await master.close();}
 assert.match(database,/^ShoegroupSchemaAudit_\d+_\d+$/);
 pool=await connect(database);
 const users=await rows(`INSERT Users(RoleID,Email,PasswordHash,FullName,Phone,IsActive) OUTPUT INSERTED.UserID VALUES(1,'schema-admin-${Date.now()}@example.test','test-only',N'Schema Admin','0901112222',1),(2,'schema-customer-${Date.now()}@example.test','test-only',N'Schema Customer','0902223333',1)`);
 [admin,customer]=users.map(u=>u.UserID);
 const location=config.db.options.instanceName?`${config.db.server};instanceName=${config.db.options.instanceName}`:`${config.db.server}:${config.db.port||1433}`;
 const url=`jdbc:sqlserver://${location};databaseName=${database};encrypt=${config.db.options.encrypt};trustServerCertificate=${config.db.options.trustServerCertificate}`;
 server=spawn(path.join(process.env.JAVA_HOME||'C:/Program Files/Java/jdk-21','bin/java.exe'),['-jar',path.join(root,'backend/target/shoegroup-api-2.0.0.jar')],{windowsHide:true,cwd:root,env:{...process.env,SPRING_DB_URL:url,DB_NAME:database,SPRING_PORT:String(port),DB_USER:config.db.user,DB_PASS:config.db.password,JWT_SECRET:config.jwt.secret,SHOEGROUP_JOBS_ENABLED:'false',EMAIL_USER:'',EMAIL_PASS:'',RATE_LIMIT_MAX_API:'10000'},stdio:['ignore','pipe','pipe']});
 server.stdout.on('data',d=>log=(log+d).slice(-10000));server.stderr.on('data',d=>log=(log+d).slice(-10000));
 server.once('error',error=>{startupError=error;});
 let ready=false;
 for(let i=0;i<180;i++){
  if(startupError)throw startupError;
  if(server.exitCode!==null)throw Error(log);
  try{const h=await request('/health');if(h.status===200){identity=h.data.catalogIdentity?.revision||'';ready=true;break;}}catch{}
  await new Promise(r=>setTimeout(r,250));
 }
 assert.ok(ready,log);
 await check('Spring starts after the physical drops; all affected read routes work',async()=>{
  const schema = (await rows(`
    SELECT OBJECT_ID('dbo.sysdiagrams','U') diagrams,COL_LENGTH('dbo.Products','ParentSKU') parentSku,
      COL_LENGTH('dbo.UserAddresses','IsVerified') verified,
      COL_LENGTH('dbo.RefundConfirmations','ConfirmedAt') refundTimestamp
  `))[0];
  assert.deepEqual(schema,{diagrams:null,parentSku:null,verified:null,refundTimestamp:null});
  for(const route of ['/products','/v2/products?sort=popular','/v2/products/featured','/inventory','/orders','/customers','/returns','/chart-data','/v2/dashboard/summary'])ok(await request(route));
 });
 let product,variant,address,discount;
 const color=(await rows("INSERT dbo.Colors(ColorName,ColorHex,IsActive,SortOrder) OUTPUT INSERTED.ColorID AS id,INSERTED.ColorName AS name VALUES(N'Màu kiểm thử schema','#52525b',1,0)"))[0];
 const size=(await rows("SELECT TOP 1 SizeID AS id FROM dbo.Sizes WHERE IsActive=1 AND SizeStandard='EU'"))[0]
   ?? (await rows("INSERT dbo.Sizes(SizeName,SizeStandard,IsActive,SortOrder) OUTPUT INSERTED.SizeID AS id VALUES(N'40','EU',1,0)"))[0];
 let body={name:'Schema cleanup audit shoe',active:true,is_featured:true,variants:[{color_id:color.id,size_id:size.id,price:200000,stock:10}],colors:[{id:color.id,name:color.name,image:'https://example.test/schema-audit.png'}]};
 await check('product create and edit preserve child SKU, prices, images and optimistic stock',async()=>{
  product=ok(await request('/products','POST',body)).ProductID;
  let p=ok(await request('/products')).find(p=>p.id===product);variant=p.variants[0];
  assert.ok(variant.sku);assert.equal(p.is_featured,true);assert.equal(Object.hasOwn(p,'parent_sku'),false);
  body={...body,name:body.name+' updated',variants:[{...body.variants[0],id:variant.id,version:variant.version,stock:12}]};
  ok(await request(`/products/${product}`,'PUT',body));
  p=ok(await request('/products')).find(p=>p.id===product);assert.equal(p.stock,12);assert.equal(p.colors[0].image,body.colors[0].image);variant=p.variants[0];
 });
 const addressBody={recipient:'Schema Customer',phone:'0902223333',province:'Hà Nội',ward:'Phường Hai Bà Trưng',line:'1 Audit Street'};
 await check('address CRUD and default switching work without IsVerified',async()=>{
  address=ok(await request('/addresses','POST',addressBody,customer),201).id;
  const second=ok(await request('/addresses','POST',{...addressBody,line:'2 Audit Street'},customer),201).id;
  ok(await request(`/addresses/${second}`,'PUT',{isDefault:true},customer));
  let list=ok(await request('/addresses','GET',undefined,customer));assert.equal(list.filter(a=>a.isDefault).length,1);assert.equal(list.find(a=>a.isDefault).id,second);assert.equal(Object.hasOwn(list[0],'isVerified'),false);
  await rejected(`UPDATE UserAddresses SET IsDefault=1 WHERE UserID=${customer}`);
  ok(await request(`/addresses/${second}`,'DELETE',undefined,customer));list=ok(await request('/addresses','GET',undefined,customer));assert.equal(list[0].id,address);assert.equal(list[0].isDefault,true);
  ok(await request('/shipping/quote','POST',{province:addressBody.province},customer));
 });
 await check('online cart reads the exact variant and changes quantity without reserving stock',async()=>{
  ok(await request('/cart/items','POST',{productId:product,variantId:variant.id,quantity:2},customer));
  ok(await request(`/cart/items/${variant.id}`,'PUT',{quantity:3},customer));
  assert.equal((await rows(`SELECT StockQuantity FROM ProductVariants WHERE ProductVariantID=${variant.id}`))[0].StockQuantity,12);
  ok(await request('/cart','DELETE',undefined,customer));
 });
 await check('role names and default-address uniqueness are enforced by SQL itself',async()=>{
  await rejected("INSERT Roles(RoleName) SELECT TOP 1 RoleName FROM Roles");
  await rejected("INSERT Roles(RoleName) VALUES('   ')");
 });
 let order;
 await check('discounted checkout stores a valid discount FK and request replay creates one order',async()=>{
  discount=ok(await request('/variantDiscounts','POST',{product_id:product,variant_id:variant.id,scope:'variant',type:'percent',value:10,quantity:20,start_date:'2026-01-01',end_date:'2099-01-01',active:true}),201).id;
  const payload={addressId:address,paymentMethod:'COD',items:[{product_id:product,product_variant_id:variant.id,quantity:2}]};
  const headers={'Idempotency-Key':randomUUID()};
  order=ok(await request('/orders','POST',payload,customer,headers)).orderId;
  assert.equal(ok(await request('/orders','POST',payload,customer,headers)).orderId,order);
  const line=(await rows(`SELECT VariantDiscountID,UnitPrice FROM OrderDetails WHERE OrderID=${order}`))[0];assert.equal(line.VariantDiscountID,discount);assert.equal(line.UnitPrice,180000);
  await rejected(`UPDATE OrderDetails SET VariantDiscountID=2147483647 WHERE OrderID=${order}`);
  await rejected(`DELETE VariantDiscounts WHERE VariantDiscountID=${discount}`);
 });
 await check('confirmation deducts stock once; cancellation restores stock and discount usage once',async()=>{
  ok(await request(`/orders/${order}/status`,'PUT',{status:'Đã xác nhận'}));
  assert.equal((await rows(`SELECT StockQuantity FROM ProductVariants WHERE ProductVariantID=${variant.id}`))[0].StockQuantity,10);
  ok(await request(`/orders/${order}/status`,'PUT',{status:'Đã hủy',reason:'Kiểm thử database, không giao hàng thật'}));
  assert.equal((await rows(`SELECT StockQuantity FROM ProductVariants WHERE ProductVariantID=${variant.id}`))[0].StockQuantity,12);
  ok(await request(`/variantDiscounts/${discount}`,'DELETE'));
 });
 await check('deleting a used address preserves the order shipping snapshot',async()=>{
  const before=(await rows(`SELECT ShippingAddress FROM Orders WHERE OrderID=${order}`))[0].ShippingAddress;
  ok(await request(`/addresses/${address}`,'DELETE',undefined,customer));
  const saved=(await rows(`SELECT AddressID,ShippingAddress FROM Orders WHERE OrderID=${order}`))[0];assert.equal(saved.AddressID,null);assert.equal(saved.ShippingAddress,before);
 });
 let sold;
 await check('POS reserves inventory and checks out a walk-in cash sale on the cleaned schema',async()=>{
  let cart=ok(await request('/pos/carts','POST'));
  cart=ok(await request(`/pos/cart/items/${variant.id}`,'PUT',{cart_id:cart.cart_id,revision:cart.revision,quantity:1}));
  sold=ok(await request('/orders','POST',{pos_cart_id:cart.cart_id,pos_cart_revision:cart.revision,customer_name:'Schema Walk-in',customer_phone:'0902223333',payment_method:'Tiền mặt',payment_status:'Đã thanh toán',status:'Đã nhận hàng',total:200000,cash_given:500000,products:[{product_id:product,product_variant_id:variant.id,quantity:1,price:200000}]},admin,{'Idempotency-Key':randomUUID()})).orderId;
  assert.equal((await rows(`SELECT StockQuantity FROM ProductVariants WHERE ProductVariantID=${variant.id}`))[0].StockQuantity,11);
 });
 await check('simple returns restore stock and record one cash refund without reviving dropped fields',async()=>{
  const d=ok(await request(`/orders/${sold}/after-sales`));
  const payload={simple:true,request_key:randomUUID(),refund_method:'CASH',items:[{order_detail_id:d.items[0].order_detail_id,quantity:1}]};
  const route=`/orders/${sold}/return-receipts`;
  ok(await request(route,'POST',payload));ok(await request(route,'POST',payload));
  assert.equal((await rows(`SELECT StockQuantity FROM ProductVariants WHERE ProductVariantID=${variant.id}`))[0].StockQuantity,12);
  const result=ok(await request(`/orders/${sold}/after-sales`));assert.equal(result.returns.length,1);assert.equal(result.refunds.length,1);assert.equal(result.refunds[0].refund_method,'CASH');assert.equal(result.refunds[0].amount,200000);
  assert.ok(result.refunds[0].completed_at);
 });
 await check('SQL integrity still passes after the product, address, checkout, POS and refund flows',async()=>{
  const check=await pool.request().query('DBCC CHECKDB WITH NO_INFOMSGS;DBCC CHECKCONSTRAINTS WITH ALL_CONSTRAINTS;');assert.equal(check.recordsets.flat().length,0);
 });
 const report={scenarios:checks,passed:checks.length,database,checkedAt:new Date().toISOString()};
 const output = path.join(root, 'tools/.work/schema-cleanup');
 fs.mkdirSync(output, { recursive: true });
 fs.writeFileSync(path.join(output,'api-results.json'),JSON.stringify(report,null,2));
 console.log(`PASS: ${checks.length} scenarios on a physically cleaned database.`);
}
main().catch(e=>{console.error(e);console.error(log.slice(-3000));process.exitCode=1;}).finally(async()=>{
 if(server&&server.exitCode===null&&!startupError){const done=new Promise(r=>server.once('exit',r));server.kill();await done;}
 if(pool)await pool.close();
 if(database){const master=await connect('master');try{await dropCopy(master,database);}finally{await master.close();}}
});
