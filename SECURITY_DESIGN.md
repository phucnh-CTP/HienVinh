# THIẾT KẾ BẢO MẬT & QUẢN TRỊ DỮ LIỆU (SECURITY DESIGN)
## HỆ THỐNG CẨM NANG THỰC HÀNH VÀ TƯ VẤN THUẾ HIỂN VINH

1. **Hard Namespace Isolation (Cách ly cứng 4 Kho dữ liệu)**:
   - Thực thi tại tầng Backend Repository (`enforceNamespaceAccess`).
   - Vai trò `SME_USER` và `HKD_USER` bị khóa vật lý không thể truy vấn bảng `vault2_expert_docs` và `vault3_qa_call_history`.
   - Khóa cứng ngữ cảnh `audience` (`SME` vs `HKD`) trong mệnh đề SQL `WHERE`.
2. **RBAC + ABAC (Phân quyền theo Vai trò và Thuộc tính)**:
   - Kết hợp Role (`SME_USER`, `HKD_USER`, `AGENT`, `EDITOR`, `EXPERT`, `ADMIN`) và Attribute (`audience_lock`, `sensitivity`, `document_status`).
3. **PII Masking (Ẩn danh dữ liệu nhạy cảm trước khi gọi Cloud LLM)**:
   - Tự động phát hiện và thay thế Mã số thuế (10 hoặc 13 chữ số), Số điện thoại, Số tài khoản ngân hàng, Email và Tên doanh nghiệp bằng token ẩn danh trước khi gửi tới `AIModelAdapter`.
4. **Immutable Audit Trail (Lưu vết kiểm toán bất biến)**:
   - Ghi nhận đầy đủ câu hỏi gốc (đã che PII), người dùng, ngữ cảnh `audience`, `transaction_date`, danh sách điều khoản pháp lý, phiên bản công thức tính thuế và câu trả lời cuối vào bảng `audit_logs`.
