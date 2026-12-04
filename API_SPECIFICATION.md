# ĐẶC TẢ API (OPENAPI 3.0 SPECIFICATION)
## HỆ THỐNG CẨM NANG THỰC HÀNH VÀ TƯ VẤN THUẾ HIỂN VINH

Toàn bộ API tuân thủ chuẩn RESTful với versioning `/api/v1/*`, xác thực qua `Authorization: Bearer <token>`, và trả về định dạng JSON chuẩn hóa.

- `POST /api/v1/auth/login` & `POST /api/v1/auth/firebase-login`: Xác thực tài khoản theo vai trò (`SME_USER`, `HKD_USER`, `AGENT`, `EDITOR`, `EXPERT`, `ADMIN`) và trả về JWT phiên làm việc kèm ngữ cảnh `audience_lock`.
- `GET /api/v1/knowledge/search`: Tìm kiếm phân tầng qua 4 Kho dữ liệu, tự động cưỡng chế **Hard Namespace Isolation** dựa trên vai trò trong token.
- `POST /api/v1/tax/calculate`: Thực thi phép tính thuế xác định (Zero-LLM Arithmetic) cho GTGT/TNDN SME, Thuế khoán/Từng lần HKD, Tiền chậm nộp & TNCN lũy tiến, Thuế Nhà thầu FCT & Tiêu thụ đặc biệt.
- `POST /api/v1/tax/unit-tests`: Thực thi bộ kiểm thử đơn vị (Unit Test Suite) với bộ dữ liệu chuẩn và trả về báo cáo đối chiếu.
- `POST /api/v1/ai/consult`: Điều phối AI Tư vấn Thuế qua State Machine 5 bước (Profile/Temporal Router → PII Masking → Diagnostic Triage → Hybrid RAG & Tax Engine → Legal Guardrail & Audit Log).
- `POST /api/v1/legal-graph/amend`: Cập nhật văn bản sửa đổi/thay thế và kích hoạt lan truyền `NEEDS_REVIEW` trên Đồ thị Hiệu lực Pháp lý.
- `GET /api/v1/call-center/tickets` & `POST /api/v1/call-center/escalate`: Quản lý hàng đợi Call Center 2 tầng và Phiếu bối cảnh `Context Card`.
- `POST /api/v1/flywheel/run-pipeline` & `POST /api/v1/flywheel/publish`: Vận hành Audio-to-Knowledge Pipeline và phê duyệt xuất bản Cẩm nang vào Kho 4.
