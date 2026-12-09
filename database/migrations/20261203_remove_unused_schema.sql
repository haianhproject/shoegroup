-- Mục đích: Dọn các phần không có chức năng sử dụng sau khi backup và chạy rehearsal.
-- THỦ CÔNG, không đăng ký trong SchemaInitializer. Dùng schema-cleanup.cjs --apply.
-- Dừng nếu có dữ liệu cần giữ; không tự chuyển giá trị có nghĩa thành rỗng để xóa.
SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRY
  BEGIN TRANSACTION;
  DECLARE @lock int;
  EXEC @lock=sys.sp_getapplock @Resource=N'ShoeGroup.SchemaCleanup.20261203',
    @LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=15000;
  IF @lock<0 THROW 51000,N'Không lấy được khóa dọn schema.',1;
  IF EXISTS(SELECT 1 FROM dbo.AppMigrations WHERE MigrationKey=N'20261203_REMOVE_UNUSED_SCHEMA')
  BEGIN
    COMMIT;
    RETURN;
  END;
  IF OBJECT_ID(N'dbo.sysdiagrams',N'U') IS NOT NULL
    EXEC(N'IF EXISTS(SELECT 1 FROM dbo.sysdiagrams) THROW 51001,N''sysdiagrams có dữ liệu; cần giữ lại sơ đồ SSMS.'',1;');
  IF COL_LENGTH(N'dbo.Products',N'ParentSKU') IS NOT NULL
    EXEC(N'IF EXISTS(SELECT 1 FROM dbo.Products WHERE NULLIF(LTRIM(RTRIM(ParentSKU)),'''') IS NOT NULL) THROW 51002,N''ParentSKU có dữ liệu cần giữ.'',1;');
  IF COL_LENGTH(N'dbo.UserAddresses',N'IsVerified') IS NOT NULL
    EXEC(N'IF EXISTS(SELECT 1 FROM dbo.UserAddresses WHERE IsVerified=1) THROW 51003,N''IsVerified có địa chỉ đã xác minh; cần giữ lại dữ liệu.'',1;');

  DROP PROCEDURE IF EXISTS dbo.sp_upgraddiagrams;
  DROP PROCEDURE IF EXISTS dbo.sp_helpdiagrams;
  DROP PROCEDURE IF EXISTS dbo.sp_helpdiagramdefinition;
  DROP PROCEDURE IF EXISTS dbo.sp_creatediagram;
  DROP PROCEDURE IF EXISTS dbo.sp_renamediagram;
  DROP PROCEDURE IF EXISTS dbo.sp_alterdiagram;
  DROP PROCEDURE IF EXISTS dbo.sp_dropdiagram;
  DROP FUNCTION IF EXISTS dbo.fn_diagramobjects;
  DROP TABLE IF EXISTS dbo.sysdiagrams;

  DECLARE @dropDefaults nvarchar(max)=N'';
  SELECT @dropDefaults+=N'ALTER TABLE '+QUOTENAME(OBJECT_SCHEMA_NAME(d.parent_object_id))+N'.'+QUOTENAME(OBJECT_NAME(d.parent_object_id))
      +N' DROP CONSTRAINT '+QUOTENAME(d.name)+N';'
  FROM sys.default_constraints d
  WHERE (d.parent_object_id=OBJECT_ID(N'dbo.Products') AND COL_NAME(d.parent_object_id,d.parent_column_id)=N'ParentSKU')
     OR (d.parent_object_id=OBJECT_ID(N'dbo.UserAddresses') AND COL_NAME(d.parent_object_id,d.parent_column_id)=N'IsVerified');
  EXEC sys.sp_executesql @dropDefaults;
  IF COL_LENGTH(N'dbo.Products',N'ParentSKU') IS NOT NULL ALTER TABLE dbo.Products DROP COLUMN ParentSKU;
  IF COL_LENGTH(N'dbo.UserAddresses',N'IsVerified') IS NOT NULL ALTER TABLE dbo.UserAddresses DROP COLUMN IsVerified;
  IF OBJECT_ID(N'dbo.ProductRead',N'V') IS NOT NULL EXEC sys.sp_refreshview N'dbo.ProductRead';
  INSERT dbo.AppMigrations(MigrationKey,AppliedAt) VALUES(N'20261203_REMOVE_UNUSED_SCHEMA',GETDATE());
  COMMIT;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT>0 ROLLBACK;
  THROW;
END CATCH;
