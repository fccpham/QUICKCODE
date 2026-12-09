# QuickCode v2.0 — Hotmail/Outlook OTP & Mail.tm OTP

Bảng điều khiển thống nhất đọc mã OTP hàng loạt (giữ đúng thứ tự từng dòng):
- **Hotmail/Outlook OTP**: Kết nối trực tiếp qua API `https://smail1s.com/get_messages` (OAuth2 Graph / IMAP / POP3 & Roundcube, **không dùng DongVan**).
- **Mail.tm OTP**: Kết nối trực tiếp qua REST API chính thức `https://api.mail.tm/messages` & `https://api.mail.tm/messages/{id}` (tích hợp bộ điều tốc tuân thủ giới hạn 8 QPS và tự động retry khi gặp HTTP 429).

## Định dạng dữ liệu hỗ trợ

### 1. Hotmail / Outlook OTP
Mỗi dòng 1 tài khoản, hỗ trợ đầy đủ các định dạng:
- `email|passmail|refresh_token|client_id`
- `user|pass|email|passmail|refresh_token|client_id`
- `email|refresh_token|client_id`
- `email|passmail` (Roundcube `wmhotmail.com`)
- `email` (Gmail Edu / EmailFake trên `smail1s.com`)

### 2. Mail.tm OTP (Tối đa 100 dòng / lần)
- Token JWT thô: `eyJhbGciOi...` (hoặc `Bearer eyJhbGciOi...`)
- Bản ghi 5 trường (token ở cột cuối): `tên|mật-khẩu|email|mật-khẩu-email|token-mail.tm`

## Chạy thử ở máy local

```bash
npm install
npm run dev
```

Mở trình duyệt tại `http://localhost:3000`.

## Deploy lên Vercel

Folder này đã được cấu hình hoàn chỉnh cho Vercel (`next.config.ts` + `vercel.json` với `maxDuration: 60` giây cho Serverless API):

### Cách 1: Đẩy lên GitHub và Import vào Vercel (Khuyên dùng)
1. Push toàn bộ thư mục này lên một repository GitHub.
2. Vào [vercel.com/new](https://vercel.com/new) -> chọn repository -> bấm **Deploy** (không cần cài đặt biến môi trường).

### Cách 2: Deploy trực tiếp bằng Vercel CLI
```bash
npm i -g vercel
vercel --prod
```
