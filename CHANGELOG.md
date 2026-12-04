# NHẬT KÝ THAY ĐỔI HỆ THỐNG (CHANGELOG)
## HỆ THỐNG CẨM NANG THỰC HÀNH VÀ TƯ VẤN THUẾ HIỂN VINH

### [1.0.0] - Bản phát hành Chính thức (Production MVP)
- **Giai đoạn 0**: Hoàn thiện bộ 11 tài liệu phân tích nghiệp vụ, kiến trúc hệ thống, đặc tả module, thiết kế CSDL, đặc tả API, thiết kế bảo mật, đăng ký rủi ro và kế hoạch kiểm thử.
- **Giai đoạn 1**: Xây dựng hệ thống xác thực IAM 6 vai trò riêng biệt (`SME_USER`, `HKD_USER`, `AGENT`, `EDITOR`, `EXPERT`, `ADMIN`) kết hợp Google Sign-In và phân tách 3 khu vực giao diện độc lập (`Public Portal`, `Agent/Expert Workspace`, `Admin/CMS Portal`).
- **Giai đoạn 2**: Khởi tạo 4 Kho dữ liệu vật lý trên PostgreSQL và Đồ thị Hiệu lực Pháp lý (`LegalDependencyGraph`) có cơ chế tự động lan truyền cảnh báo `NEEDS_REVIEW`.
- **Giai đoạn 3**: Xây dựng `DeterministicTaxEngine` độc lập hoàn toàn với LLM cho 4 nhóm sắc thuế (GTGT/TNDN SME, Thuế HKD TT40, Chậm nộp & TNCN lũy tiến, Nhà thầu FCT & TTĐB) kèm `AIOrchestratorStateMachine` và `PIIMasker`.
- **Giai đoạn 4 & 5**: Xây dựng phân hệ Call Center 2 tầng, `Context Card`, `Audio-to-Knowledge Flywheel Pipeline` và hệ thống `Audit Trail` bất biến.
