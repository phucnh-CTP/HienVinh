# SỔ ĐĂNG KÝ QUẢN TRỊ RỦI RO HỆ THỐNG (RISK REGISTER)
## HỆ THỐNG CẨM NANG THỰC HÀNH VÀ TƯ VẤN THUẾ HIỂN VINH

Tài liệu này lưu trữ chi tiết ma trận rủi ro kỹ thuật, pháp lý và bảo mật cùng cơ chế kiểm soát tự động đã được cài đặt trong hệ thống.

1. **Rủi ro Sai lệch Ngữ cảnh Pháp lý (SME vs HKD)** – *Kiểm soát bởi*: `ProfileTemporalRouter` & Database `audience_scope` isolation.
2. **Rủi ro Sai số Tính toán Thuế (LLM Arithmetic Hallucination)** – *Kiểm soát bởi*: `DeterministicTaxEngine` với bảng `tax_rules` được định nghĩa theo thời kỳ hiệu lực.
3. **Rủi ro Truy cập Trái phép Kho Nội bộ (Prompt Injection / Privilege Escalation)** – *Kiểm soát bởi*: `HardNamespaceGuard` tại tầng API Middleware và Database Repository.
4. **Rủi ro Rò rỉ Dữ liệu Định danh (PII Leakage to Cloud AI)** – *Kiểm soát bởi*: `PIIMaskingService` tự động che MST, SĐT, Email, Số tài khoản trước khi gọi LLM.
5. **Rủi ro Trích dẫn Văn bản Hết hiệu lực (Outdated Legal Citation)** – *Kiểm soát bởi*: `LegalDependencyGraph` tự động lan truyền trạng thái `NEEDS_REVIEW` và `LegalRiskGuardrail` chặn kết luận khi văn bản hết hiệu lực.
