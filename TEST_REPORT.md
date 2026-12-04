# BÁO CÁO KIỂM THỬ HỆ THỐNG (TEST REPORT)
## HỆ THỐNG CẨM NANG THỰC HÀNH VÀ TƯ VẤN THUẾ HIỂN VINH

Hệ thống tích hợp sẵn **Bộ Kiểm thử Tự động (Automated Unit & Security Test Suite)** tại API `/api/v1/tax/unit-tests` và có thể kích hoạt trực tiếp trên giao diện Công cụ Tính thuế hoặc Quản trị Hệ thống:

1. **TC-TAX-01 (SME - Thuế GTGT theo Thời điểm Giao dịch)**: Kiểm tra hóa đơn dịch vụ phát sinh trong thời kỳ giảm thuế GTGT 8% so với thời kỳ 10% tiêu chuẩn.
2. **TC-TAX-02 (SME - Thuế TNDN & Chi phí không được trừ)**: Kiểm tra loại trừ chi phí không có hóa đơn hợp pháp trước khi nhân thuế suất TNDN 20%.
3. **TC-TAX-03 (HKD - Ranh giới Ngưỡng miễn thuế 100 triệu đồng/năm)**: Kiểm tra hộ kinh doanh có doanh thu $\le 100.000.000\text{ đ/năm}$ được miễn 100% thuế GTGT và TNCN theo Điều 4 Thông tư 40/2021/TT-BTC.
4. **TC-TAX-04 (HKD - Thuế Khoán/Kê khai theo Nhóm ngành nghề)**: Kiểm tra tính thuế thương mại phân phối hàng hóa ($1\%\text{ GTGT} + 0.5\%\text{ TNCN}$) và dịch vụ ($5\%\text{ GTGT} + 2\%\text{ TNCN}$).
5. **TC-TAX-05 (Quản lý thuế - Tiền chậm nộp 0.03%/ngày)**: Kiểm tra công thức $\text{Tiền chậm nộp} = \text{Số thuế chậm nộp} \times 0.03\% \times \text{Số ngày}$ theo Luật Quản lý thuế 38/2019/QH14.
6. **TC-TAX-06 (TNCN - Biểu thuế Lũy tiến từng phần 7 bậc)**: Kiểm tra giảm trừ gia cảnh bản thân (11 triệu) và người phụ thuộc (4.4 triệu/người) cùng 7 bậc lũy tiến theo Thông tư 111/2013/TT-BTC.
7. **TC-TAX-07 (FCT - Thuế Nhà thầu nước ngoài)**: Kiểm tra quy đổi doanh thu NET sang GROSS và tính thuế TNDN, GTGT nhà thầu theo Thông tư 103/2014/TT-BTC.
8. **TC-TAX-08 (TTĐB - Thuế Tiêu thụ đặc biệt)**: Kiểm tra công thức quy đổi giá tính thuế TTĐB từ giá bán chưa có GTGT.
9. **TC-SEC-09 (Hard Namespace Isolation & PII Masking)**: Kiểm tra chặn truy cập Kho 2/Kho 3 từ tài khoản SME/HKD và kiểm tra ẩn danh MST/SĐT trước khi gọi LLM.
