# ShoeGroup

Ứng dụng bán giày thể thao dùng Vue, Spring Boot và SQL Server 2022.

## Chạy dự án

1. Cài Node.js 22+, JDK 17+ và SQL Server 2022.
2. Tạo database trống trong SSMS và chạy [database/schema.sql](database/schema.sql) trên database đó. Nếu đã có database ShoeGroup, tiếp tục dùng database hiện tại.
3. Chép [backend/.env.example](backend/.env.example) thành backend/.env rồi điền cấu hình SQL Server và JWT của máy.
4. Chạy npm run setup một lần, sau đó npm run dev.

Frontend chạy ở http://localhost:3000 và API ở http://localhost:5000. Với database mới, có thể đăng ký qua giao diện rồi cấp RoleID = 1 trong bảng dbo.Users cho đúng tài khoản quản trị do bạn tạo. Đăng nhập lại sau khi cấp quyền.

## Kiểm tra

```sh
npm test
npm run audit:source
npm run build
npm run build:api
npm run test:spring:sql
```

Nguồn giao diện nằm trong `frontend/src`, API trong `backend/src/main` và migration trong `database/migrations`. Các kiểm thử tương thích dùng `backend/legacy-express`.

Chạy `npm run test:storefront` khi ứng dụng đang mở trên máy có Chrome và Playwright. Có thể đặt `CODEX_NODE_MODULES` trỏ đến thư mục node_modules chứa Playwright. Bài kiểm tra dùng giỏ khách riêng trên ba kích thước màn hình và chặn các yêu cầu ghi API. Mặc định dùng sản phẩm 12. Đặt `UI_PRODUCT_ID` để thử mẫu khác có ít nhất hai màu và một cỡ chỉ còn hàng ở một màu.

## Database hiện có

Spring áp dụng các migration thông thường khi khởi động. Để dọn schema trên một database đã có dữ liệu, chạy `npm run db:cleanup -- --rehearse` để kiểm tra trên bản sao. Chạy `npm run db:cleanup -- --apply` sau khi dừng Spring. Công cụ kiểm tra bản sao lưu trước khi áp dụng migration.

`npm run db:export` lưu bản sao SQL đầy đủ trong `tools/.work/database-exports`. Dùng `npm run db:verify -- <đường-dẫn-file>` để thử phục hồi một bản xuất vào database kiểm thử.
