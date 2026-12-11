-- Áp dụng sau khi sao lưu và cập nhật API. Mã giảm giá theo đơn vẫn có lượt sử dụng riêng.
SET XACT_ABORT ON;
BEGIN TRY
  BEGIN TRANSACTION;
  IF COL_LENGTH(N'dbo.VariantDiscounts',N'Quantity') IS NOT NULL
    EXEC sys.sp_executesql N'
      UPDATE dbo.VariantDiscounts SET IsActive=0
      WHERE IsActive=1 AND Quantity>0 AND ISNULL(UsedCount,0)>=Quantity
        AND (EndDate IS NULL OR EndDate>=GETDATE());';

  DECLARE @defaults nvarchar(max)=N'';
  SELECT @defaults+=N'ALTER TABLE dbo.VariantDiscounts DROP CONSTRAINT '+QUOTENAME(name)+N';'
  FROM sys.default_constraints
  WHERE parent_object_id=OBJECT_ID(N'dbo.VariantDiscounts')
    AND COL_NAME(parent_object_id,parent_column_id) IN (N'Quantity',N'Reason');
  IF @defaults<>N'' EXEC sys.sp_executesql @defaults;

  IF COL_LENGTH(N'dbo.VariantDiscounts',N'Quantity') IS NOT NULL ALTER TABLE dbo.VariantDiscounts DROP COLUMN Quantity;
  IF COL_LENGTH(N'dbo.VariantDiscounts',N'Reason') IS NOT NULL ALTER TABLE dbo.VariantDiscounts DROP COLUMN Reason;
  IF OBJECT_ID(N'dbo.VariantDiscountRead',N'V') IS NOT NULL EXEC sys.sp_refreshview N'dbo.VariantDiscountRead';
  COMMIT;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT>0 ROLLBACK;
  THROW;
END CATCH;
