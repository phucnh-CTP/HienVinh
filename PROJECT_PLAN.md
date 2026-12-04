# KẾ HOẠCH DỰ ÁN, BÁO CÁO KIỂM THỬ & HƯỚNG DẪN TRIỂN KHAI
## HỆ THỐNG CẨM NANG THỰC HÀNH VÀ TƯ VẤN THUẾ HIỂN VINH

---

## 1. Tiến độ Thực hiện theo 5 Giai đoạn (PROJECT_PLAN & DEVELOPMENT_STATUS)
- **Giai đoạn 0 (Discovery & Architecture Validation)**: Hoàn thành 100% bộ tài liệu phân tích yêu cầu, ma trận RBAC/ABAC, kiến trúc 4 kho dữ liệu, đồ thị pháp lý và đăng ký rủi ro.
- **Giai đoạn 1 (UI/UX & Foundation)**: Hoàn thành Design System chuẩn ngành Tài chính - Pháp luật Việt Nam, tách biệt 3 phân hệ giao diện (`Public Portal`, `Agent/Expert Workspace`, `Admin/CMS Portal`), khởi tạo Cloud SQL PostgreSQL và hệ thống xác thực IAM 6 vai trò.
- **Giai đoạn 2 (Knowledge Management & Legal Dependency Graph)**: Hoàn thành 4 Kho dữ liệu vật lý trên PostgreSQL, cơ chế tìm kiếm kết hợp (Hybrid Retrieval) và thuật toán lan truyền trạng thái `NEEDS_REVIEW` khi văn bản pháp luật thay đổi.
- **Giai đoạn 3 (AI Orchestrator & Deterministic Tax Engine)**: Hoàn thành State Machine 5 bước, bộ lọc PII Masking, Model Adapter kết nối Gemini (`gemini-4-hydrogen`) tại Backend, và động cơ tính thuế xác định cho đủ 4 nhóm sắc thuế kèm bộ Unit Test tự động.
- **Giai đoạn 4 (Call Center & Audio-to-Knowledge Flywheel)**: Hoàn thành quản lý Ticket 2 tầng, Phiếu bối cảnh `Context Card`, và pipeline chuyển hóa cuộc gọi thành bản nháp Cẩm nang khi chủ đề lặp lại $\ge 3$ lần/tuần.
- **Giai đoạn 5 (Integration, Verification & Production Readiness)**: Kiểm thử cách ly SME/HKD, kiểm thử chặn truy cập Kho 2/Kho 3 đối với tài khoản Public, kiểm thử biên tính thuế và lưu vết Audit Trail.

---

## 2. Hướng dẫn Vận hành & Kiểm thử Phân quyền (DEPLOYMENT_GUIDE & TEST_REPORT)
Hệ thống đã được cấu hình sẵn 6 tài khoản chuyên biệt tương ứng với 6 vai trò trong Ma trận RBAC + ABAC để Chủ dự án đăng nhập nghiệm thu thực tế:

1. **Kế toán Doanh nghiệp SME (`sme@hienvinhtax.vn` / `HienVinh@2026`)**: Khóa cứng ngữ cảnh `SME`, chỉ truy cập Kho 1 & Kho 4 phạm vi Doanh nghiệp.
2. **Chủ Hộ kinh doanh HKD (`hkd@hienvinhtax.vn` / `HienVinh@2026`)**: Khóa cứng ngữ cảnh `HKD`, chỉ truy cập Kho 1 & Kho 4 phạm vi Hộ kinh doanh.
3. **Tư vấn viên Call Center Tầng 1 (`agent@hienvinhtax.vn` / `HienVinh@2026`)**: Truy cập `Agent Workspace`, tiếp nhận Context Card, tra cứu cả 4 Kho dữ liệu.
4. **Biên tập viên Nội dung (`editor@hienvinhtax.vn` / `HienVinh@2026`)**: Xử lý cảnh báo `NEEDS_REVIEW` từ Đồ thị Pháp lý và biên tập bản nháp từ Audio Flywheel.
5. **Chuyên gia Thuế Tầng 2 (`expert@hienvinhtax.vn` / `HienVinh@2026`)**: Giải quyết Ticket phức tạp Tầng 2, phê duyệt và xuất bản Cẩm nang vào Kho 4.
6. **Quản trị viên Hệ thống (`admin@hienvinhtax.vn` / `HienVinh@2026`)**: Quản trị toàn hệ thống, Bảng quy tắc thuế (`tax_rules`), Đồ thị Pháp lý và Audit Log.
