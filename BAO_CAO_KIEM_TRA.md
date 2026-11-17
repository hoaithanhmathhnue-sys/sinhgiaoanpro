# BÁO CÁO KIỂM TRA & SỬA LỖI — sinhgiaoanpro

Ngày: 17/11/2026 · Nhánh: `fix/review-and-improvements` · Căn cứ: tài liệu chuẩn API (`api.md`)

## Tóm tắt
- Đã cập nhật model mặc định `gemini-3.8-flash`, chuỗi dự phòng 7 model theo đúng api.md, thinkingLevel MEDIUM/LOW, phân loại lỗi chính xác hơn, thêm xử lý lỗi mạng.
- `tsc --noEmit` sạch, `vite build` thành công, kiểm thử giả lập 16/16 ca đúng như thiết kế (xem mục 5).
- **Chưa kiểm thử với API key thật.**

## 1. Đã sửa

### 1.1 API key / model (theo api.md)
| Vấn đề | Sửa |
|---|---|
| Danh sách model / fallback cũ | `GEMINI_MODELS` và `GEMINI_FALLBACK_MODELS`: 3.8-flash → 3.7-flash → 3.5-flash-lite → 3.6-flash → 3.5-flash → 3.1-flash-lite → 2.5-flash |
| Model mặc định | `DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash'`; constructor `GeminiService` dùng hằng này |
| Khóa localStorage cũ giữ model lỗi thời | Khóa mới `gemini_model_id_v38`, xóa khóa cũ `gemini_model`; model đã lưu chỉ được dùng nếu hợp lệ với provider đang chọn |
| Provider lạ trong localStorage | Chỉ chấp nhận `agent-platform`, còn lại đưa về `gemini` |
| Agent Platform fallback có model `pro-preview` | Bỏ `gemini-3.1-pro-preview` khỏi chuỗi fallback (vẫn chọn tay được) |
| thinkingLevel HIGH khi sinh giáo án (chậm, dễ 503/504) | Bước chính MEDIUM; phân tích mẫu, trích lịch, gợi ý phương pháp dùng LOW; chỉ gửi `thinkingConfig` cho Gemini 3.x qua Gemini API, không gửi cho Agent Platform |
| Bước gợi ý phương pháp (JSON) gọi không có thinkingConfig | Dùng `buildConfig(..., LOW)` thống nhất |

### 1.2 Code / xử lý lỗi
- `parseApiError` viết lại: đọc `status`/`code` trước, sau đó mới tìm `"code": NNN` trong thông báo. Bỏ cách dò số trần (`\b429\b`…) vì dễ khớp nhầm với mã request. Thứ tự kiểm tra: key sai (API_KEY_INVALID/401) → 429 → 403 → 5xx/quá tải → 404 → 400 → mạng.
- Thêm loại lỗi `NETWORK_ERROR` (Failed to fetch…): tự chuyển sang model kế tiếp, kèm thông báo tiếng Việt dễ hiểu.
- Lỗi 400 do model không hỗ trợ `thinkingConfig`: thử lại **cùng model** không kèm thinkingConfig, rồi mới báo lỗi.
- Key sai → dừng ngay sau 1 request, không thử tiếp các model khác.
- Thêm `.gitignore` (node_modules, .env).

### 1.3 Bảo mật (phát hiện, CHƯA sửa — cần anh/chị quyết định)
- `src/data/accounts.ts` để cứng danh sách tài khoản Premium **kèm mật khẩu** trong code phía trình duyệt; `validateLogin` cũng chạy phía client. Ai mở DevTools cũng xem được toàn bộ mật khẩu.
- Giới hạn dùng miễn phí (`free_usage_count`) lưu trong localStorage, xóa là dùng tiếp được.
- API key người dùng lưu dạng rõ trong localStorage (chấp nhận được với app chạy ở client, nhưng nên ghi chú cho người dùng).

## 2. Chưa sửa
- Thư mục `dist/` đang được commit vào repo nhưng **không** được build lại trong PR này (tránh diff lớn). Nếu hosting đọc `dist/` có sẵn thì cần build lại sau khi merge.
- Chưa có cơ chế xoay nhiều key / cooldown khi bị 429 (app chỉ dùng 1 key).
- Bundle > 500 kB (cảnh báo của Vite), chưa tách chunk.

## 3. Đề xuất
1. Chuyển xác thực tài khoản sang backend (Supabase/Firebase Auth hoặc serverless function), xóa mật khẩu khỏi code client và **đổi toàn bộ mật khẩu hiện có** vì chúng đã lộ trong lịch sử git.
2. Đếm lượt dùng miễn phí ở phía server.
3. Tách chunk (dynamic import cho docx/pdf) để giảm thời gian tải.
4. Bỏ `dist/` khỏi git, để Vercel/Netlify tự build.

## 4. Checklist sau khi merge
- [ ] Mở app, nhập key thật → sinh 1 giáo án ngắn thành công.
- [ ] Mở DevTools → Application: không còn khóa `gemini_model`, có `gemini_model_id_v38`.
- [ ] Nhập key sai → báo "API Key không hợp lệ" ngay.
- [ ] Thử chọn Agent Platform (nếu dùng) → không lỗi thinkingConfig.

## 5. Kiểm thử đã chạy
- `npx tsc --noEmit -p .` → exit 0.
- `npx vite build` → thành công (build ra thư mục tạm, không đụng `dist/` của repo).
- Kiểm thử giả lập (ghi đè `fetch`, trả phản hồi lỗi kiểu Google):
  - Phân loại lỗi: 9/9 đúng (key sai dạng 400 và 401, 429, 503, 504, 404, 403, 400 thinking, lỗi mạng). Ca thứ 10 — thông báo chỉ có số trần "…503", không có status — trả về UNKNOWN đúng như thiết kế, vì cách dò số trần đã được cố ý bỏ (xem 1.2).
  - 503 ở 3.8 → tự chuyển sang 3.7, gọi `onFallback` 1 lần ✔
  - analyzeSample gửi `thinkingLevel: LOW` ✔
  - 400 do thinkingConfig → thử lại cùng model không kèm thinking ✔
  - Key sai → dừng sau 1 request ✔
  - Lỗi mạng → chuyển model ✔
  - Toàn bộ 503 → thử đủ 7 model theo đúng thứ tự, báo "quá tải" ✔
