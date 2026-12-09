-- Mục đích: Củng cố khóa và ràng buộc đang được ứng dụng sử dụng; không sửa dữ liệu.
SET NOCOUNT OFF;
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;
BEGIN TRY
  BEGIN TRANSACTION;
  IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.UserAddresses') AND name=N'UX_UserAddresses_OneDefault')
    CREATE UNIQUE INDEX UX_UserAddresses_OneDefault ON dbo.UserAddresses(UserID) WHERE IsDefault=1;
  IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.Roles') AND name=N'UQ_Roles_RoleName')
    CREATE UNIQUE INDEX UQ_Roles_RoleName ON dbo.Roles(RoleName);
  IF OBJECT_ID(N'dbo.CK_Roles_Name',N'C') IS NULL
    ALTER TABLE dbo.Roles WITH CHECK ADD CONSTRAINT CK_Roles_Name CHECK(LEN(LTRIM(RTRIM(RoleName)))>0);
  IF OBJECT_ID(N'dbo.FK_OrderDetails_VariantDiscounts',N'F') IS NULL
    ALTER TABLE dbo.OrderDetails WITH CHECK ADD CONSTRAINT FK_OrderDetails_VariantDiscounts
      FOREIGN KEY(VariantDiscountID) REFERENCES dbo.VariantDiscounts(VariantDiscountID);

  -- Một CHECK duy nhất cho tồn không âm, một UNIQUE duy nhất cho voucher trên đơn.
  IF OBJECT_ID(N'dbo.CK_ProductVariants_Stock_NonNegative',N'C') IS NOT NULL
     AND OBJECT_ID(N'dbo.CK_ProductVariants_StockQuantity_NonNegative',N'C') IS NOT NULL
     AND (SELECT REPLACE(REPLACE(REPLACE(definition,N'(',N''),N')',N''),N' ',N'') FROM sys.check_constraints WHERE object_id=OBJECT_ID(N'dbo.CK_ProductVariants_Stock_NonNegative'))
       =(SELECT REPLACE(REPLACE(REPLACE(definition,N'(',N''),N')',N''),N' ',N'') FROM sys.check_constraints WHERE object_id=OBJECT_ID(N'dbo.CK_ProductVariants_StockQuantity_NonNegative'))
    ALTER TABLE dbo.ProductVariants DROP CONSTRAINT CK_ProductVariants_StockQuantity_NonNegative;
  IF EXISTS (SELECT 1 FROM sys.indexes i WHERE i.object_id=OBJECT_ID(N'dbo.CouponRedemptions') AND i.name=N'UQ_CouponRedemptions_Order' AND i.is_unique=1 AND i.is_disabled=0 AND i.has_filter=0
      AND (SELECT COUNT(*) FROM sys.index_columns c WHERE c.object_id=i.object_id AND c.index_id=i.index_id)=1
      AND EXISTS (SELECT 1 FROM sys.index_columns c WHERE c.object_id=i.object_id AND c.index_id=i.index_id AND COL_NAME(c.object_id,c.column_id)=N'OrderID'))
     AND EXISTS (SELECT 1 FROM sys.indexes i WHERE i.object_id=OBJECT_ID(N'dbo.CouponRedemptions') AND i.name=N'UX_CouponRedemptions_Order' AND i.is_unique=1 AND i.is_unique_constraint=0 AND i.has_filter=0
      AND (SELECT COUNT(*) FROM sys.index_columns c WHERE c.object_id=i.object_id AND c.index_id=i.index_id)=1
      AND EXISTS (SELECT 1 FROM sys.index_columns c WHERE c.object_id=i.object_id AND c.index_id=i.index_id AND COL_NAME(c.object_id,c.column_id)=N'OrderID'))
    DROP INDEX UX_CouponRedemptions_Order ON dbo.CouponRedemptions;
  COMMIT;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT>0 ROLLBACK;
  THROW;
END CATCH;
