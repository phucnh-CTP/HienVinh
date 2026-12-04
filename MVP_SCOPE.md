# PHẠM VI TRIỂN KHAI MVP & ĐĂNG KÝ RỦI RO (MVP SCOPE & RISK REGISTER)
## HỆ THỐNG CẨM NANG THỰC HÀNH VÀ TƯ VẤN THUẾ HIỂN VINH

---

## PHẦN I. PHẠM VI TRIỂN KHAI MVP (MVP_SCOPE)

Bản MVP vận hành thực tế bao gồm đầy đủ các cấu phần cốt lõi để nghiệm thu kiến trúc và nghiệp vụ:

1. **Hệ thống Xác thực & Phân quyền 6 Vai trò thực tế (`SME_USER`, `HKD_USER`, `AGENT`, `EDITOR`, `EXPERT`, `ADMIN`)**:
   - Đăng nhập bằng tài khoản/mật khẩu riêng biệt cho từng vai trò (kèm hỗ trợ Google Sign-In).
   - Thực thi **Hard Context Lock** (SME vs HKD) và **Hard Namespace Isolation** (chặn cứng Kho 2 & Kho 3 đối với người dùng bên ngoài).
2. **Cơ sở dữ liệu PostgreSQL thật trên Cloud SQL**:
   - Đầy đủ các bảng dữ liệu cho 4 Kho tri thức, Đồ thị quan hệ văn bản pháp luật, Bảng quy tắc thuế có phiên bản, Ticket & Context Card, Pipeline Audio-to-Knowledge và Audit Trail.
   - Nạp sẵn dữ liệu pháp quy chuẩn xác (Thông tư 40/2021/TT-BTC, Thông tư 88/2021/TT-BTC, Luật Quản lý thuế 38/2019/QH14, Luật Thuế TNDN, Nghị định giảm thuế GTGT, Thông tư 103/2014/TT-BTC về Thuế nhà thầu, Thông tư 111/2013/TT-BTC về Thuế TNCN).
3. **Deterministic Tax Calculation Engine (4 nhóm sắc thuế)**:
   - Hoạt động 100% bằng mã nguồn xác định, không phụ thuộc LLM, kèm trang Kiểm thử tự động (Unit Test Suite) chạy trực tiếp.
4. **AI Orchestrator State Machine + Gemini Model Adapter**:
   - Tích hợp PII Masking, Profile & Temporal Router, Diagnostic Triage, Tiered Hybrid Retrieval, Legal Guardrail và tự động sinh Context Card chuyển Call Center.
5. **3 Phân hệ Giao diện Độc lập (Public Portal, Agent/Expert Workspace, Admin/CMS Portal)**:
   - Giao diện tiếng Việt chuẩn mực, thân thiện với kế toán và hộ kinh doanh.

---

## PHẦN II. ĐĂNG KÝ VÀ QUẢN TRỊ RỦI RO (RISK REGISTER)

| Mã Rủi ro | Mô tả Rủi ro | Mức độ | Giải pháp Phòng ngừa & Giảm thiểu trong Hệ thống |
|---|---|---|---|
| **RISK-01** | AI áp dụng nhầm quy định thuế của Doanh nghiệp cho Hộ kinh doanh (hoặc ngược lại) | **Nghiêm trọng (Critical)** | Bắt buộc khóa `audience` (`SME` hoặc `HKD`) tại tầng xác thực và truyền thẳng vào mệnh đề `WHERE` của mọi truy vấn Kho 1, Kho 4 và Tax Engine. |
| **RISK-02** | LLM tự ý cộng trừ nhân chia tiền thuế dẫn đến sai lệch số học (Hallucinated Math) | **Nghiêm trọng (Critical)** | Cấm LLM tính toán; mọi phép tính phải gọi qua API `/api/v1/tax/calculate` của `DeterministicTaxEngine` sử dụng số học chính xác và Rule Table. |
| **RISK-03** | Lộ lọt tài liệu bí quyết kiểm toán nội bộ (Kho 2) hoặc dữ liệu cuộc gọi (Kho 3) qua Prompt Injection | **Nghiêm trọng (Critical)** | Thực thi **Hard Namespace Isolation** tại tầng Backend Repository: truy vấn của Public AI chỉ kết nối vào bảng Kho 1 và Kho 4; hoàn toàn không có đường dẫn code đọc Kho 2 và Kho 3. |
| **RISK-04** | Tư vấn dựa trên văn bản pháp luật đã hết hiệu lực hoặc đã bị sửa đổi tại thời điểm phát sinh giao dịch | **Cao (High)** | Xây dựng `TemporalRouter` kiểm tra `transaction_date` với `effective_from`/`effective_to` và `LegalDependencyGraph` tự động đánh dấu `NEEDS_REVIEW` khi văn bản gốc thay đổi. |
| **RISK-05** | Lộ thông tin nhạy cảm của khách hàng (Mã số thuế, SĐT, Tên công ty, STK) lên Cloud LLM | **Cao (High)** | Chạy bộ lọc `PIIMasker` (Regex + thực thể) tại Backend trước khi gọi `AIModelAdapter` và ghi nhận vào `audit_logs`. |
