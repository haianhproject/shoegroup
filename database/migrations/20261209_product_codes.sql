-- Mã hiển thị ổn định theo ID tăng tự động và dài hơn khi vượt 9999.
SET ANSI_NULLS ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET QUOTED_IDENTIFIER ON;
SET NUMERIC_ROUNDABORT OFF;

IF COL_LENGTH(N'dbo.Products',N'ProductCode') IS NULL
  ALTER TABLE dbo.Products ADD ProductCode AS (
    CONVERT(varchar(12),'SP'+REPLICATE('0',CASE WHEN ProductID<10000 THEN 4-LEN(CONVERT(varchar(10),ProductID)) ELSE 0 END)+CONVERT(varchar(10),ProductID))
  ) PERSISTED;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.Products') AND name=N'UX_Products_ProductCode')
  CREATE UNIQUE INDEX UX_Products_ProductCode ON dbo.Products(ProductCode);
IF OBJECT_ID(N'dbo.CK_Products_NameLength',N'C') IS NULL
  ALTER TABLE dbo.Products WITH CHECK ADD CONSTRAINT CK_Products_NameLength
    CHECK (LEN(LTRIM(RTRIM(ProductName)))>0 AND DATALENGTH(ProductName)<=200);
IF OBJECT_ID(N'dbo.ProductRead',N'V') IS NOT NULL EXEC sys.sp_refreshview N'dbo.ProductRead';
