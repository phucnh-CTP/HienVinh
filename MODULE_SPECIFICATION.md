# ĐẶC TẢ CHI TIẾT CÁC MODULE (MODULE SPECIFICATION)
## HỆ THỐNG CẨM NANG THỰC HÀNH VÀ TƯ VẤN THUẾ HIỂN VINH

---

## 1. Danh mục Module Hệ thống

### Module 1: `IAM & Hard Namespace Security Gate`
- **Trách nhiệm**: Xác thực người dùng (JWT Bearer Token + Firebase Auth integration), kiểm tra quyền RBAC + ABAC và khóa cứng không gian truy cập dữ liệu.
- **Quy tắc bất biến**:
  - Nếu `user.role IN ('PUBLIC_USER', 'SME_USER', 'HKD_USER')`: Chỉ cho phép truy vấn `Vault 1` (trạng thái `ACTIVE`) và `Vault 4` (trạng thái `PUBLISHED`) đúng theo `user.audience`. Mọi yêu cầu đọc `Vault 2` hoặc `Vault 3` lập tức bị chặn với mã lỗi `403 FORBIDDEN_NAMESPACE_VIOLATION`.

### Module 2: `Deterministic Tax Calculation Engine`
- **Trách nhiệm**: Tính toán chính xác nghĩa vụ thuế bằng mã nguồn xác định, tuyệt đối không dùng LLM để tính toán số học.
- **Các bộ tính toán (Calculators)**:
  1. `SmeVatCitCalculator`: Tính thuế GTGT (phương pháp khấu trừ 8%/10% theo thời điểm giao dịch `transaction_date`, kiểm tra hiệu lực Nghị định giảm thuế GTGT) và thuế TNDN (thuế suất tiêu chuẩn 20%, ưu đãi thuế, chi phí không được trừ).
  2. `HkdTaxCalculator`: Tính thuế Hộ kinh doanh theo Thông tư 40/2021/TT-BTC (kiểm tra ngưỡng miễn thuế 100 triệu đồng/năm; tính tỷ lệ % GTGT và TNCN cho 4 nhóm ngành: Phân phối/Cung cấp hàng hóa 1.5%; Dịch vụ/Xây dựng không bao thầu 7%; Sản xuất/Vận tải/Dịch vụ gắn với hàng hóa 4.5%; Hoạt động khác 3%).
  3. `LatePaymentAndPitCalculator`: Tính tiền chậm nộp thuế ($0.03\% \times \text{Số tiền thuế chậm nộp} \times \text{Số ngày chậm nộp}$ theo Luật Quản lý thuế 38/2019/QH14) và Thuế TNCN từ tiền lương, tiền công theo biểu lũy tiến từng phần 7 bậc (giảm trừ bản thân 11 triệu/tháng, người phụ thuộc 4.4 triệu/người/tháng).
  4. `FctAndSctCalculator`: Tính Thuế Nhà thầu nước ngoài (FCT - phương pháp tỷ lệ % tính thuế GTGT và TNDN trên doanh thu Gross/Net theo Thông tư 103/2014/TT-BTC) và Thuế Tiêu thụ đặc biệt ($\text{Giá tính thuế TTĐB} = \frac{\text{Giá bán chưa GTGT}}{1 + \text{Thuế suất TTĐB}}$).

### Module 3: `AI Orchestrator State Machine & Model Adapter`
- **Trách nhiệm**: Điều phối luồng tư vấn AI qua 5 trạng thái kiểm soát:
  - `STATE_1_CONTEXT_CHECK`: Xác thực `audience` (`SME`/`HKD`) và `transaction_date`.
  - `STATE_2_PII_MASKING`: Ẩn danh MST, SĐT, Email, STK, Tên doanh nghiệp.
  - `STATE_3_DIAGNOSTIC_TRIAGE`: Đánh giá độ đầy đủ của câu hỏi; trả về câu hỏi làm rõ nếu thiếu dữ kiện.
  - `STATE_4_HYBRID_RAG_AND_TAX_ENGINE`: Truy xuất Kho 4 + Kho 1 và gọi `TaxCalculationEngine` (nếu có số liệu tính thuế).
  - `STATE_5_LEGAL_GUARDRAIL_AND_AUDIT`: Kiểm tra hiệu lực pháp lý của văn bản trích dẫn, sinh Context Card nếu cần chuyển chuyên gia, và lưu `audit_logs`.

### Module 4: `4-Vault Knowledge Management & Legal Dependency Graph`
- **Trách nhiệm**: Quản lý 4 kho tri thức tách biệt và đồ thị quan hệ hiệu lực văn bản (`SUPERSEDES`, `AMENDS`, `REPLACES`, `IMPLEMENTS`, `REFERENCES`).
- **Cơ chế Lan truyền (Graph Cascade)**: Khi một nút văn bản trong Kho 1 bị sửa đổi hoặc hết hiệu lực, module tự động quét các cạnh đồ thị và đánh dấu `NEEDS_REVIEW` cho toàn bộ bài Cẩm nang (Kho 4) và Q&A (Kho 3) phụ thuộc.

### Module 5: `Call Center CRM & Audio-to-Knowledge Flywheel`
- **Trách nhiệm**: Quản lý Ticket 2 tầng (Agent Tầng 1 & Expert Tầng 2), Phiếu bối cảnh (`ContextCard`), VoIP Adapter và pipeline chuyển hóa cuộc gọi thành bản nháp Cẩm nang khi phát hiện chủ đề lặp lại $\ge 3$ lần/tuần.
