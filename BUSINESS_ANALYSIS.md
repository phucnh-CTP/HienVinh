# PHÂN TÍCH NGHIỆP VỤ & MA TRẬN PHÂN QUYỀN (BUSINESS ANALYSIS)
## HỆ THỐNG CẨM NANG THỰC HÀNH VÀ TƯ VẤN THUẾ HIỂN VINH

**Phiên bản:** 1.0.0  
**Giai đoạn:** Giai đoạn 0 – Discovery & Architecture Validation

---

## 1. Phân tích Đặc thù Nghiệp vụ Thuế Việt Nam (SME vs Hộ Kinh Doanh)

Sự khác biệt pháp lý giữa Doanh nghiệp (SME) và Hộ kinh doanh (HKD) là nguyên nhân hàng đầu dẫn đến sai sót khi tư vấn tự động:

| Tiêu chí nghiệp vụ | Doanh nghiệp (SME) | Hộ kinh doanh (HKD) |
|---|---|---|
| **Văn bản pháp lý chủ đạo** | Luật Thuế GTGT, Luật Thuế TNDN, Thông tư 200/2014/TT-BTC hoặc Thông tư 133/2016/TT-BTC | Thông tư 40/2021/TT-BTC (Thuế GTGT, TNCN HKD), Thông tư 88/2021/TT-BTC (Chế độ kế toán HKD) |
| **Các sắc thuế chính** | Thuế GTGT (Khấu trừ / Trực tiếp), Thuế TNDN (20% trên lợi nhuận tính thuế), Thuế TNCN, Thuế Nhà thầu (FCT) | Thuế GTGT + Thuế TNCN tính theo **Tỷ lệ % trên doanh thu** theo từng nhóm ngành nghề (Khoán hoặc Kê khai / Từng lần phát sinh) |
| **Ngưỡng miễn thuế** | Không áp dụng ngưỡng miễn thuế theo doanh thu (trừ ưu đãi thuế TNDN theo địa bàn/lĩnh vực) | Doanh thu từ **100 triệu đồng/năm trở xuống** không phải nộp thuế GTGT và không phải nộp thuế TNCN (Điều 4 TT 40/2021/TT-BTC) |
| **Chế độ sổ sách & Hóa đơn** | Hạch toán kép (Nợ/Có), Báo cáo tài chính năm, Hóa đơn GTGT hoặc Hóa đơn bán hàng điện tử | Hạch toán đơn (7 sổ kế toán đơn giản theo TT 88), Hóa đơn điện tử khởi tạo từ máy tính tiền hoặc hóa đơn bán hàng |

**Kết luận kiến trúc**: Hệ thống bắt buộc phải khóa cứng `audience` (`SME` hoặc `HKD`) ngay từ phiên đăng nhập và truyền xuyên suốt xuống mọi truy vấn Kho 1, Kho 4 và Tax Calculation Engine.

---

## 2. Ma trận Vai trò và Quyền hạn (RBAC + ABAC Matrix)

Hệ thống định nghĩa 7 nhóm vai trò với quyền truy cập tách biệt rõ ràng:

| Vai trò (Role) | Mã Role | Ngữ cảnh (`audience`) | Kho 1 (Pháp luật) | Kho 2 (Tài liệu Chuyên gia) | Kho 3 (Lịch sử Q&A/Call) | Kho 4 (Cẩm nang Thực hành) | Quyền Nghiệp vụ Đặc thù |
|---|---|---|---|---|---|---|---|
| **Khách vãng lai** | `PUBLIC_USER` | Chọn tạm thời | Chỉ xem văn bản Public | **CẤM TRUY CẬP (403)** | **CẤM TRUY CẬP (403)** | Chỉ xem bài `PUBLISHED` | Xem trang giới thiệu, yêu cầu đăng nhập để tư vấn chuyên sâu |
| **Doanh nghiệp SME** | `SME_USER` | Khóa cứng `SME` | Đọc văn bản thuộc phạm vi `SME` / `BOTH` | **CẤM TRUY CẬP (403)** | **CẤM TRUY CẬP (403)** | Đọc bài `PUBLISHED` của `SME` | Hỏi AI SME, Tính thuế SME/FCT/TNCN/Chậm nộp, Tạo Ticket/Đặt lịch |
| **Hộ kinh doanh** | `HKD_USER` | Khóa cứng `HKD` | Đọc văn bản thuộc phạm vi `HKD` / `BOTH` | **CẤM TRUY CẬP (403)** | **CẤM TRUY CẬP (403)** | Đọc bài `PUBLISHED` của `HKD` | Hỏi AI HKD, Tính thuế HKD/Chậm nộp, Tạo Ticket/Đặt lịch |
| **Tư vấn viên Tầng 1** | `AGENT` | Đa ngữ cảnh (`SME` & `HKD`) | Đọc toàn bộ | Đọc tài liệu hướng dẫn Tầng 1 (`INTERNAL_ONLY`) | Đọc & Ghi lịch sử Q&A, Call Transcript | Đọc toàn bộ bài `PUBLISHED` | Xử lý Ticket Tầng 1, Xem Context Card, Chuyển tiếp Ticket lên Expert Tầng 2 |
| **Biên tập viên** | `EDITOR` | Đa ngữ cảnh (`SME` & `HKD`) | Đọc & Cập nhật dự thảo văn bản | Đọc tài liệu chuyên gia | Đọc Transcript & Chủ đề Flywheel | Tạo mới, Biên tập bài `DRAFT` / `NEEDS_REVIEW` | Nhận cảnh báo từ Legal Dependency Graph, Biên tập AI Draft từ Call Center |
| **Chuyên gia Thuế Tầng 2** | `EXPERT` | Đa ngữ cảnh (`SME` & `HKD`) | Toàn quyền Đọc & Kiểm chứng | Toàn quyền Đọc & Đóng góp (`INTERNAL_ONLY`) | Toàn quyền Đọc & Đánh giá chất lượng | **Phê duyệt (`APPROVE`) & Xuất bản (`PUBLISH`)** | Giải quyết Ticket phức tạp Tầng 2, Phê duyệt Cẩm nang trước khi ra Public |
| **Quản trị hệ thống** | `ADMIN` | Toàn hệ thống (`ALL`) | Toàn quyền CRUD & Quản trị Graph | Toàn quyền CRUD | Toàn quyền CRUD | Toàn quyền CRUD | Quản lý người dùng, RBAC, Quy tắc tính thuế (`tax_rules`), Xem Audit Trail |

---

## 3. Luồng Nghiệp vụ Chính (Core Business Workflows)

### 3.1. Luồng Tư vấn AI có Kiểm soát (Controlled State-Machine Consultation)
1. **Bước 1 (Context & Temporal Validation)**: Nhận câu hỏi + `audience` (`SME`/`HKD`) + `transaction_date`.
2. **Bước 2 (PII Masking)**: Quét Regex + NER nội bộ để che Mã số thuế (`[MST_MASKED]`), Số điện thoại (`[PHONE_MASKED]`), Tên công ty (`[COMPANY_MASKED]`), Số tài khoản (`[BANK_MASKED]`).
3. **Bước 3 (Diagnostic Triage)**: Kiểm tra xem câu hỏi có đủ tham số quyết định chưa. Nếu thiếu (ví dụ: hỏi "Nộp thuế bao nhiêu?" nhưng chưa rõ ngành nghề thương mại hay dịch vụ), hệ thống trả về trạng thái `NEEDS_TRIAGE` kèm danh sách câu hỏi lựa chọn nhanh.
4. **Bước 4 (Deterministic Tax Calculation & Hybrid RAG)**:
   - Nếu có yêu cầu tính số tiền thuế: Trích xuất tham số → Gọi `TaxCalculationEngine` → Lấy kết quả chính xác + công thức + căn cứ pháp lý.
   - Truy xuất ưu tiên Kho 4 (`PUBLISHED`, đúng `audience`) và đối chiếu Kho 1 (còn hiệu lực tại `transaction_date`).
5. **Bước 5 (Legal & Risk Guardrail + Audit Trail)**:
   - Kiểm tra xem văn bản căn cứ có bị hết hiệu lực (`EXPIRED`) hoặc đang chờ rà soát (`NEEDS_REVIEW`) hay không.
   - Nếu độ tin cậy thấp hoặc rủi ro thanh tra cao: Chặn kết luận tự động, khuyến nghị chuyển Chuyên gia và tự động sinh **Context Card**.
   - Ghi nhận toàn bộ phiên vào `audit_logs`.

### 3.2. Luồng Đồ thị Hiệu lực Pháp lý (Legal Dependency Graph Cascade)
1. Văn bản mới được ban hành (ví dụ: Nghị định mới quy định chính sách giảm thuế GTGT hoặc Luật Thuế GTGT sửa đổi nâng ngưỡng doanh thu HKD).
2. Admin/Editor thêm văn bản mới vào Kho 1 và tạo cạnh quan hệ `AMENDS` hoặc `REPLACES` trỏ tới điều khoản của văn bản cũ.
3. Hệ thống tự động duyệt đồ thị (`legal_edges`), tìm tất cả các bài Cẩm nang (Kho 4) và Lịch sử Q&A (Kho 3) đang tham chiếu đến điều khoản cũ.
4. Tự động chuyển trạng thái các bài Cẩm nang bị ảnh hưởng sang `NEEDS_REVIEW`, tạo nhiệm vụ biên tập và hiển thị cảnh báo rõ ràng mà không tự ý xóa bài cũ.
