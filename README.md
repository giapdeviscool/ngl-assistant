# NGL Assistant

Chạy trên Mac có Google Chrome và Node.js 20 trở lên.

```sh
cd ~/Work/ngl-assistant
npm install
sh run.sh
```

Chrome mở bằng profile riêng trong `.profile`. Đăng nhập NGL và mở một hoạt động bài tập trong tab tool vừa mở. Trong Terminal nhập `read` để xuất chữ đang hiển thị và các ô nhập, kể cả nội dung trong iframe, vào `session/questions.json`. Lệnh này tạo lại `session/answers.json` trống.

Điền file đáp án theo mã ô trong questions.json. Giữ nguyên signature.

```json
{
  "signature": "GIỮ_NGUYÊN_GIÁ_TRỊ_TOOL_TẠO",
  "answers": [
    { "id": "f1-0", "value": "has been" },
    { "id": "f1-1", "checked": true },
    { "id": "f1-2", "value": "option-value" }
  ]
}
```

Ô văn bản dùng `value`. Radio/checkbox dùng `checked`. Dropdown dùng `value` của option. Nhập `fill` trong Terminal để tool điền và xác minh từng ô. Kiểm tra rồi bấm nút kiểm tra/nộp bài trong Chrome. Nhập `quit` để đóng tool.

Tool hiện hỗ trợ ô nhập, radio, checkbox và dropdown tiêu chuẩn. Bài kéo thả, canvas, phát âm và bài nghe cần thao tác hoặc xử lý riêng. Lệnh read/fill thao tác trên tab đầu tiên do tool mở. Phiên đăng nhập và câu hỏi lưu cục bộ. Đáp án do người dùng cung cấp, phù hợp chế độ chưa có API key đã chọn.

Bài chọn câu dùng đáp án dạng {"id":"f2-23","action":"click","text":"nguyên văn câu trong questions.json"}. Tool kiểm tra đúng nội dung và xác nhận DOM đổi trạng thái sau khi bấm. Đọc lại trang bằng read trước khi chạy lại fill để tránh bấm đảo lựa chọn.
