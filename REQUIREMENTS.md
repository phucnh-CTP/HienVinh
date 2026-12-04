# ĐẶC TẢ YÊU CẦU HỆ THỐNG (REQUIREMENTS SPECIFICATION)
## HỆ THỐNG CẨM NANG THỰC HÀNH VÀ TƯ VẤN THUẾ HIỂN VINH

**Phiên bản:** 1.0.0  
**Giai đoạn:** Giai đoạn 0 – Discovery & Architecture Validation  
**Trạng thái:** Đã phê duyệt triển khai

---

## 1. Mục tiêu Hệ thống
Xây dựng nền tảng **Cẩm nang Thực hành và Tư vấn Thuế Hiển Vinh** phục vụ doanh nghiệp vừa và nhỏ (SME), Hộ kinh doanh (HKD), đội ngũ tư vấn viên tổng đài (Call Center Agent), chuyên gia thuế (Tax Expert) và đội ngũ biên tập nội dung (Editor/Admin).

Hệ thống giải quyết 4 bài toán cốt lõi:
1. **Cách ly cứng ngữ cảnh pháp lý (Hard Context Isolation)**: Ngăn chặn tuyệt đối việc áp dụng nhầm văn bản pháp luật của Doanh nghiệp (Luật Thuế TNDN, phương pháp khấu trừ/trực tiếp cho tổ chức) sang Hộ kinh doanh (Thông tư 40/2021/TT-BTC, Thông tư 88/2021/TT-BTC) và ngược lại.
2. **Loại bỏ ảo giác số học (Zero-LLM Tax Arithmetic)**: Toàn bộ phép tính tiền thuế, tiền phạt chậm nộp phải do **Deterministic Tax Calculation Engine** thực hiện dựa trên bảng quy tắc có thời hạn hiệu lực (`effective_from`, `effective_to`).
3. **Cách ly vật lý 4 Kho dữ liệu (Hard Namespace Isolation)**: AI công khai chỉ được phép đọc Kho 1 (Văn bản pháp luật công khai) và Kho 4 (Cẩm nang thực hành đã duyệt). Kho 2 (Bí quyết chuyên gia) và Kho 3 (Lịch sử Q&A/Call nội bộ) chỉ dành cho nhân sự nội bộ theo phân quyền RBAC + ABAC.
4. **Vòng lặp chuyển hóa tri thức (Audio-to-Knowledge Data Flywheel)**: Tự động hóa quy trình từ ghi âm cuộc gọi Call Center → Nhận diện giọng nói (STT) → Ẩn danh dữ liệu nhạy cảm (PII Masking) → Phát hiện chủ đề lặp lại ($\ge 3$ cuộc gọi/tuần) → Sinh bản nháp Cẩm nang → Biên tập & Chuyên gia duyệt → Xuất bản vào Kho 4.

---

## 2. Yêu cầu Chức năng (Functional Requirements)

### FR-01: Phân hệ Cổng thông tin Công khai (Public Portal - SME & HKD)
- **FR-01.1**: Bắt buộc xác thực vai trò và khóa ngữ cảnh pháp lý (`audience = SME` hoặc `audience = HKD`) kèm ngày phát sinh giao dịch (`transaction_date`).
- **FR-01.2**: Tìm kiếm và tra cứu Cẩm nang thực hành (Kho 4), Checklist chứng từ, Biểu mẫu kế toán-thuế và Văn bản pháp luật gốc (Kho 1) theo đúng đối tượng đã khóa.
- **FR-01.3**: Trợ lý AI Tư vấn Thuế hoạt động theo quy trình State Machine 5 bước, có bước hỏi làm rõ (Diagnostic Triage) khi thiếu thông tin trọng yếu.
- **FR-01.4**: Công cụ Tính thuế Độc lập cho 4 nhóm sắc thuế (GTGT & TNDN SME; Thuế khoán & từng lần phát sinh HKD; Tiền chậm nộp & TNCN lũy tiến; Thuế Nhà thầu FCT & Tiêu thụ đặc biệt).
- **FR-01.5**: Chuyển tiếp yêu cầu sang Call Center kèm **Phiếu bối cảnh (Context Card)** hoặc đặt lịch hẹn trực tiếp với Chuyên gia thuế.

### FR-02: Phân hệ Điều phối AI (AI Orchestrator Engine)
- **FR-02.1 (Profile & Temporal Router)**: Kiểm tra bắt buộc 2 tham số `audience` và `transaction_date`, không tự ý suy đoán ngày giao dịch nếu nghiệp vụ cần đối chiếu hiệu lực văn bản.
- **FR-02.2 (Diagnostic Triage)**: Sinh câu hỏi trắc nghiệm nhanh (phương pháp tính thuế, ngành nghề, tình trạng hóa đơn, địa bàn) khi câu hỏi của người dùng chưa đủ dữ kiện kết luận.
- **FR-02.3 (Tiered Hybrid Retrieval)**: Truy xuất kết hợp Full-Text Search + Metadata Filtering + Reranking theo thứ tự ưu tiên: Kho 4 (Cẩm nang đã duyệt) → Kho 1 (Văn bản pháp luật gốc).
- **FR-02.4 (Legal & Risk Guardrail)**: Phát hiện văn bản hết hiệu lực, văn bản bị sửa đổi/thay thế, tình huống rủi ro thanh tra cao để cảnh báo hoặc từ chối kết luận chắc chắn và đề xuất chuyển chuyên gia.

### FR-03: Phân hệ Tính toán Thuế Xác định (Tax Calculation Engine)
- **FR-03.1**: Tách biệt hoàn toàn khỏi LLM; nhận đầu vào JSON đã chuẩn hóa và tính toán bằng thuật toán Decimal Arithmetic.
- **FR-03.2**: Hỗ trợ truy vấn bảng quy tắc (`tax_rules`) theo ngày giao dịch (`transaction_date`) và trả về chi tiết công thức, từng bước tính, phiên bản quy tắc (`rule_version`) cùng điều khoản pháp lý.

### FR-04: Phân hệ Quản trị 4 Kho Tri thức & Đồ thị Hiệu lực Pháp lý (Knowledge & Legal Graph)
- **FR-04.1**: Quản lý cấu trúc phân cấp Kho 1 đến cấp `Văn bản → Chương → Điều → Khoản → Điểm`.
- **FR-04.2**: Quản lý Đồ thị quan hệ pháp lý (`SUPERSEDES`, `AMENDS`, `REPLACES`, `IMPLEMENTS`, `REFERENCES`). Khi văn bản mới sửa đổi/thay thế văn bản cũ, tự động truy vết và đánh dấu `NEEDS_REVIEW` cho các bài Cẩm nang (Kho 4) và Q&A (Kho 3) liên kết.
- **FR-04.3**: Quy trình biên tập chặt chẽ: `DRAFT → NEEDS_REVIEW → APPROVED → PUBLISHED` (không tự động xuất bản hoặc xóa bài cũ khi chưa có phê duyệt).

### FR-05: Phân hệ Call Center Workspace & Audio-to-Knowledge Pipeline
- **FR-05.1**: Quản lý hàng đợi Ticket 2 tầng (Tầng 1: Tư vấn viên Agent; Tầng 2: Chuyên gia Expert) kèm Context Card đầy đủ.
- **FR-05.2**: Cho phép Agent/Expert tra cứu xuyên suốt cả 4 Kho dữ liệu (bao gồm Kho 2 Tài liệu chuyên gia `INTERNAL_ONLY` và Kho 3 Lịch sử Q&A).
- **FR-05.3**: Pipeline xử lý ghi âm cuộc gọi: `Call Recording → STT → PII Masking (che MST, SĐT, tên DN, STK) → Gom nhóm chủ đề (≥ 3 cuộc gọi/tuần) → Tạo AI Knowledge Draft → Editor duyệt → Expert phê duyệt → Xuất bản vào Kho 4`.

---

## 3. Yêu cầu Phi chức năng (Non-Functional Requirements)
- **NFR-01 (Bảo mật & Cách ly dữ liệu)**: Thực thi RBAC + ABAC tại tầng API Middleware và Database Query Layer. Chặn vật lý mọi truy vấn từ tài khoản Public/SME/HKD vào Kho 2 và Kho 3.
- **NFR-02 (Bảo vệ dữ liệu cá nhân - PII)**: Che toàn bộ Mã số thuế, Số điện thoại, Số tài khoản ngân hàng, Email và Tên công ty cụ thể trước khi gửi prompt ra Cloud LLM.
- **NFR-03 (Lưu vết kiểm toán - Audit Trail)**: Mọi phiên tư vấn AI và phép tính thuế đều phải lưu vết bất biến (câu hỏi gốc, ngữ cảnh, phiên bản luật, phiên bản công thức, trích dẫn, kết quả cuối).
- **NFR-04 (Trải nghiệm UI/UX)**: Giao diện tiếng Việt chuẩn mực, dễ hiểu cho kế toán và chủ hộ kinh doanh; tốc độ phản hồi giao diện $< 200\text{ms}$; hiển thị số liệu bằng font chữ đẳng rộng (`tabular-nums`).
