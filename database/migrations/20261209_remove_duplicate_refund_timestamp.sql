-- Giao dịch hoàn tiền đã lưu thời điểm hoàn tất tại PaymentTransactions.CompletedAt.
SET XACT_ABORT ON;
BEGIN TRY
  BEGIN TRANSACTION;
  DECLARE @lock int;
  EXEC @lock=sys.sp_getapplock @Resource=N'shoegroup-schema',
    @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=15000;
  IF @lock<0 THROW 51004,N'Không lấy được khóa cập nhật schema.',1;

  IF COL_LENGTH(N'dbo.RefundConfirmations',N'ConfirmedAt') IS NOT NULL
  BEGIN
    -- Hai thời điểm được ghi liên tiếp trong cùng giao dịch. Giữ cột nếu có bản ghi cần đối soát.
    EXEC sys.sp_executesql N'
      IF EXISTS (
        SELECT 1
        FROM dbo.RefundConfirmations AS rc WITH (HOLDLOCK)
        LEFT JOIN dbo.PaymentTransactions AS pt WITH (HOLDLOCK) ON pt.TransactionID=rc.TransactionID
        WHERE pt.CompletedAt IS NULL OR pt.Status<>N''SUCCESS''
           OR ABS(DATEDIFF_BIG(millisecond,pt.CompletedAt,rc.ConfirmedAt))>1000
      ) THROW 51005,N''Có thời điểm xác nhận hoàn tiền cần giữ để đối soát.'',1;';

    DECLARE @default sysname;
    SELECT @default=name
    FROM sys.default_constraints
    WHERE parent_object_id=OBJECT_ID(N'dbo.RefundConfirmations')
      AND COL_NAME(parent_object_id,parent_column_id)=N'ConfirmedAt';
    IF @default IS NOT NULL
    BEGIN
      DECLARE @drop nvarchar(max)=N'ALTER TABLE dbo.RefundConfirmations DROP CONSTRAINT '+QUOTENAME(@default);
      EXEC sys.sp_executesql @drop;
    END;
    ALTER TABLE dbo.RefundConfirmations DROP COLUMN ConfirmedAt;
  END;
  COMMIT;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT>0 ROLLBACK;
  THROW;
END CATCH;
