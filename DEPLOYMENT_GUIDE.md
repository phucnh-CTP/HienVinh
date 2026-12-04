# HƯỚNG DẪN TRIỂN KHAI VÀ VẬN HÀNH (DEPLOYMENT GUIDE)
## HỆ THỐNG CẨM NANG THỰC HÀNH VÀ TƯ VẤN THUẾ HIỂN VINH

## 1. Kiến trúc Triển khai
Hệ thống vận hành trên kiến trúc tách biệt Frontend SPA và Backend REST API kết nối với **Cloud SQL for PostgreSQL** qua Drizzle ORM và Unix Domain Socket (`SQL_HOST`).

## 2. Biến Môi trường (Environment Variables)
- `GEMINI_API_KEY`: Khóa kết nối Cloud AI thông qua Backend `AIModelAdapter` (tuyệt đối không xuất hiện ở Frontend).
- `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`: Thông tin kết nối Cloud SQL Pool cho ứng dụng runtime.
- `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`: Thông tin quản trị phục vụ migration schema qua `drizzle.config.ts`.

## 3. Khởi chạy & Nghiệm thu
- Môi trường phát triển / Cloud Run: `npm run dev` (chạy `tsx server.ts` trên cổng 3000 phục vụ cả REST API `/api/v1/*` và giao diện Frontend).
- Build sản xuất: `npm run build` và `npm start`.
