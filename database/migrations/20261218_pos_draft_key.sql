-- Khóa của tab giúp tìm lại phiếu nếu mất phản hồi khi giữ hàng lần đầu.
IF COL_LENGTH(N'dbo.PosCarts', N'DraftKey') IS NULL
  ALTER TABLE dbo.PosCarts ADD DraftKey uniqueidentifier NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.PosCarts') AND name=N'UX_PosCarts_UserDraft')
  CREATE UNIQUE INDEX UX_PosCarts_UserDraft ON dbo.PosCarts(UserID, DraftKey) WHERE DraftKey IS NOT NULL;
