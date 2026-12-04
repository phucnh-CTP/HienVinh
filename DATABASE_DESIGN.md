# TÀI LIỆU THIẾT KẾ CƠ SỞ DỮ LIỆU & ĐẶC TẢ API & BẢO MẬT
## HỆ THỐNG CẨM NANG THỰC HÀNH VÀ TƯ VẤN THUẾ HIỂN VINH

---

## 1. Thiết kế Cơ sở dữ liệu (DATABASE_DESIGN)
Cơ sở dữ liệu PostgreSQL trên Cloud SQL được tổ chức thành 4 phân khu tri thức độc lập và các bảng điều phối nghiệp vụ:

- **`users`**: Quản lý tài khoản, vai trò (`SME_USER`, `HKD_USER`, `AGENT`, `EDITOR`, `EXPERT`, `ADMIN`), ngữ cảnh pháp lý khóa cứng (`audience_lock`: `SME` | `HKD` | `ALL`), mật khẩu băm (`password_hash`).
- **`vault1_legal_nodes`**: Kho 1 – Văn bản pháp luật phân cấp (`DOC`, `CHAPTER`, `ARTICLE`, `CLAUSE`, `POINT`), số hiệu văn bản (`doc_number`), cơ quan ban hành, ngày hiệu lực (`effective_from`), ngày hết hiệu lực (`effective_to`), đối tượng áp dụng (`SME`, `HKD`, `BOTH`), trạng thái (`ACTIVE`, `AMENDED`, `EXPIRED`).
- **`legal_dependency_edges`**: Đồ thị quan hệ pháp lý (`source_node_id`, `target_node_id`, `relation_type`: `SUPERSEDES` | `AMENDS` | `REPLACES` | `IMPLEMENTS` | `REFERENCES`).
- **`vault2_expert_docs`**: Kho 2 – Tài liệu chuyên gia, kinh nghiệm quyết toán, lưu ý thanh tra. Cột `sensitivity` khóa cứng giá trị `'INTERNAL_ONLY'`.
- **`vault3_qa_call_history`**: Kho 3 – Lịch sử hỏi đáp & transcript cuộc gọi đã ẩn danh PII, lưu `answered_date` và mảng `legal_node_ids`.
- **`vault4_handbooks`**: Kho 4 – Cẩm nang thực hành, quy trình, checklist chứng từ cho `SME` hoặc `HKD`. Lưu `version`, `status` (`DRAFT`, `NEEDS_REVIEW`, `APPROVED`, `PUBLISHED`), `legal_node_ids`, `editor_name`, `approver_name`, `approved_at`.
- **`tax_rules`**: Bảng quy tắc tính thuế có phiên bản (`rule_code`, `rule_version`, `tax_category`, `audience`, `effective_from`, `effective_to`, `parameters_json`, `legal_basis`).
- **`tickets_and_context_cards`**: Hàng đợi Call Center 2 tầng (`TIER_1_AGENT`, `TIER_2_EXPERT`) kèm Phiếu bối cảnh AI (`context_card_json`).
- **`audio_flywheel_jobs`**: Pipeline chuyển hóa cuộc gọi thành tri thức (`recording_code`, `raw_transcript`, `masked_transcript`, `detected_topic`, `weekly_frequency`, `ai_draft_json`, `pipeline_status`).
- **`audit_logs`**: Nhật ký kiểm toán bất biến cho mọi phiên tư vấn và tính thuế.

---

## 2. Đặc tả Giao diện Lập trình Ứng dụng (API_SPECIFICATION - OpenAPI v1)
Toàn bộ giao tiếp FE/BE đi qua prefix `/api/v1` với cơ chế xác thực Bearer Token:

- `POST /api/v1/auth/login` – Đăng nhập xác thực theo vai trò và nhận JWT Token + Profile ngữ cảnh.
- `GET /api/v1/auth/me` – Kiểm tra phiên đăng nhập hiện tại.
- `GET /api/v1/knowledge/search` – Tìm kiếm phân tầng có kiểm soát **Hard Namespace Isolation** theo Role & Audience.
- `POST /api/v1/tax/calculate` – Gọi **Deterministic Tax Calculation Engine** (GTGT/TNDN SME, Khoán/Từng lần HKD, Chậm nộp/TNCN, FCT/TTĐB).
- `POST /api/v1/tax/run-unit-tests` – Chạy bộ kiểm thử tự động (Unit Tests) xác minh độ chính xác của Tax Calculation Engine.
- `POST /api/v1/ai/consult` – Gọi **AI Orchestrator State Machine** (PII Masking → Profile/Temporal Router → Diagnostic Triage → Hybrid RAG + Tax Engine → Legal Guardrail → Audit Log).
- `POST /api/v1/legal-graph/trigger-change` – Cập nhật văn bản pháp luật mới và kích hoạt lan truyền `NEEDS_REVIEW` trên Đồ thị Hiệu lực Pháp lý.
- `GET /api/v1/call-center/tickets` & `POST /api/v1/call-center/tickets` – Quản lý Ticket và Context Card 2 tầng.
- `POST /api/v1/flywheel/process-call` & `POST /api/v1/flywheel/approve-draft` – Chạy pipeline Audio-to-Knowledge và phê duyệt xuất bản vào Kho 4.
- `GET /api/v1/admin/audit-logs` & `GET /api/v1/docs/phase0` – Truy xuất nhật ký kiểm toán bất biến và toàn bộ hồ sơ kiến trúc.
