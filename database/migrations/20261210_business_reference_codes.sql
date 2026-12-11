-- Mã tra cứu tự sinh từ khóa chính, tối thiểu 4 chữ số và tăng độ dài khi cần.
SET XACT_ABORT ON;
BEGIN TRY
  BEGIN TRANSACTION;
  IF COL_LENGTH(N'dbo.Categories',N'CategoryCode') IS NULL
    ALTER TABLE dbo.Categories ADD CategoryCode AS (CONVERT(varchar(12),'BM'+REPLICATE('0',CASE WHEN [CategoryID]<10000 THEN 4-LEN(CONVERT(varchar(10),[CategoryID])) ELSE 0 END)+CONVERT(varchar(10),[CategoryID])));
  IF COL_LENGTH(N'dbo.Brands',N'BrandCode') IS NULL
    ALTER TABLE dbo.Brands ADD BrandCode AS (CONVERT(varchar(12),'TH'+REPLICATE('0',CASE WHEN [BrandID]<10000 THEN 4-LEN(CONVERT(varchar(10),[BrandID])) ELSE 0 END)+CONVERT(varchar(10),[BrandID])));
  IF COL_LENGTH(N'dbo.Materials',N'MaterialCode') IS NULL
    ALTER TABLE dbo.Materials ADD MaterialCode AS (CONVERT(varchar(12),'CL'+REPLICATE('0',CASE WHEN [MaterialID]<10000 THEN 4-LEN(CONVERT(varchar(10),[MaterialID])) ELSE 0 END)+CONVERT(varchar(10),[MaterialID])));
  IF COL_LENGTH(N'dbo.VariantDiscounts',N'PromotionCode') IS NULL
    ALTER TABLE dbo.VariantDiscounts ADD PromotionCode AS (CONVERT(varchar(12),'KM'+REPLICATE('0',CASE WHEN [VariantDiscountID]<10000 THEN 4-LEN(CONVERT(varchar(10),[VariantDiscountID])) ELSE 0 END)+CONVERT(varchar(10),[VariantDiscountID])));
  IF COL_LENGTH(N'dbo.Users',N'AccountCode') IS NULL
    ALTER TABLE dbo.Users ADD AccountCode AS (CONVERT(varchar(12),'TK'+REPLICATE('0',CASE WHEN [UserID]<10000 THEN 4-LEN(CONVERT(varchar(10),[UserID])) ELSE 0 END)+CONVERT(varchar(10),[UserID])));
  IF COL_LENGTH(N'dbo.Users',N'CustomerCode') IS NULL
    ALTER TABLE dbo.Users ADD CustomerCode AS (CONVERT(varchar(12),'KH'+REPLICATE('0',CASE WHEN [UserID]<10000 THEN 4-LEN(CONVERT(varchar(10),[UserID])) ELSE 0 END)+CONVERT(varchar(10),[UserID])));
  IF COL_LENGTH(N'dbo.OrderReturns',N'ReturnCode') IS NULL
    ALTER TABLE dbo.OrderReturns ADD ReturnCode AS (CONVERT(varchar(12),'PT'+REPLICATE('0',CASE WHEN [ReturnID]<10000 THEN 4-LEN(CONVERT(varchar(10),[ReturnID])) ELSE 0 END)+CONVERT(varchar(10),[ReturnID])));
  IF COL_LENGTH(N'dbo.PosCarts',N'CartCode') IS NULL
    ALTER TABLE dbo.PosCarts ADD CartCode AS (CONVERT(varchar(12),'CQ'+REPLICATE('0',CASE WHEN [PosCartID]<10000 THEN 4-LEN(CONVERT(varchar(10),[PosCartID])) ELSE 0 END)+CONVERT(varchar(10),[PosCartID])));
  IF OBJECT_ID(N'dbo.VariantDiscountRead',N'V') IS NOT NULL EXEC sys.sp_refreshview N'dbo.VariantDiscountRead';
  COMMIT;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT>0 ROLLBACK;
  THROW;
END CATCH;
