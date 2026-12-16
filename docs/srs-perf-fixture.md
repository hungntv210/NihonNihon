# Dữ liệu thử riêng cho 100 lượt ôn SRS

Công cụ này tạo **file mới**, chỉ dùng fixture công khai `data/fixtures/openjlpt.json`
và schema hiện có. Không mở hay sao chép DB học thật. Không sửa schema hoặc luật học.
Đây là dữ liệu giả lập để đo hiệu năng, không phải bộ bài học đã duyệt.

## Tạo DB

Chạy trong một checkout/worktree thử riêng, có Node 24+ và dependency của repo:

```powershell
npm run data:srs-perf -- data/perf/srs-100.sqlite
```

Đường dẫn đích là bắt buộc; đường dẫn thông thường được đề xuất là
`data/perf/srs-100.sqlite`. Công cụ chỉ cho ghi bên trong `data/perf/` của checkout
chứa công cụ; toàn bộ thư mục này đã gitignore. Công cụ từ chối file tồn tại,
symlink/junction, thư mục private/production/backup, đích ngoài vùng perf và đích
trong thư mục `NIHON_DB_PATH` hoặc `NIHON_BACKUP_DIR` đang được cấu hình. Nếu shell
đang mang cấu hình production khiến cổng bảo vệ từ chối, dùng shell/checkout thử
riêng; không đổi cấu hình production để chạy seed. Không có tùy chọn ghi đè.

Kết quả hiện tại: **100 thẻ đến hạn**, 69 từ vựng + 4 kanji + 27 ngữ pháp,
đều kiểu recognition, trạng thái FSRS đã ôn và quá hạn. Công cụ lặp nguyên văn các
mục từ/ngữ pháp công khai với ID `perf:*`; kanji giữ bốn chữ gốc vì schema yêu cầu
chữ duy nhất. Giữ nguồn, giấy phép và attribution OpenJLPT của fixture. Chỉ trạng
thái FSRS và ID bản lặp là giả lập. Không có lịch sử học thật hoặc tài khoản trong DB.

## Chạy instance thứ hai trên loopback, cổng 3100

Chỉ thực hiện khi bắt đầu một lượt thử riêng. Không chạy trong checkout production;
không sao chép `.env`/`.env.local` của production. Trong worktree thử, tạo mật khẩu
thử mới bằng lệnh tương tác (mật khẩu được ẩn, không nằm trong lịch sử shell):

```powershell
npm run auth:password
```

Lưu dòng hash được trả về vào `.env.local` **của worktree thử**. App hiện chỉ có một
người học và đăng nhập bằng mật khẩu, không có tên tài khoản hay bảng users; mật khẩu
lấy từ bước trên, hash lấy từ `NIHON_PASSWORD_HASH`, không nằm trong file SQLite.
Tạo `SESSION_SECRET` riêng bằng `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`
và lưu vào cùng file. Không gửi các giá trị này vào chat hoặc commit chúng.

Các dòng cấu hình trong `.env.local` của instance thử (hai giá trị dưới đây phải
được thay bằng giá trị thử vừa tạo):

```dotenv
NIHON_PASSWORD_HASH=<hash vừa tạo bằng auth:password>
SESSION_SECRET=<chuỗi ngẫu nhiên riêng vừa tạo>
APP_ORIGIN=http://localhost:3100
NIHON_DB_PATH=data/perf/srs-100.sqlite
NIHON_DB_ROLE=snapshot
NIHON_SETTINGS_PATH=data/perf/settings.json
NIHON_ROADMAP_PATH=data/perf/private/today-roadmap.json
NIHON_BACKUP_DIR=data/perf/backups
NIHON_RECORDINGS_DIR=data/perf/recordings
NIHON_JLPT_PATH=data/perf/private/jlpt-daily
NIHON_LOOKUP_CONTEXT_PATH=data/perf/private/lookup-sentences.json
NIHON_SHADOWING_HISTORY_PATH=data/perf/private/shadowing-history.json
NIHON_REMINDERS_DB_PATH=data/perf/private/reminders.sqlite
NIHON_JMDICT_DB_PATH=data/perf/private/jmdict.sqlite
```

Biến môi trường của shell có ưu tiên hơn file. Dùng shell thử sạch, kiểm tra không
có biến production ghi đè các đường dẫn trên. Mọi file phụ và backup cũng ở vùng perf.

```powershell
npm run build
npm run start -- --port 3100
```

Instance này chỉ nghe `127.0.0.1:3100`. Mở `http://localhost:3100/login` trên máy để
kiểm tra đăng nhập. **Chưa mở lên mạng.** Để mở từ điện thoại qua Tailscale, cần một
bước riêng được chủ dự án duyệt: chọn địa chỉ HTTPS/cổng riêng, cấu hình
`tailscale serve` trỏ tới loopback 3100, đổi `APP_ORIGIN` của instance thử cho đúng
địa chỉ đã duyệt rồi khởi động lại instance thử. Không đổi proxy/cổng production.
Tài liệu này không thực hiện hoặc cấp phép bước Tailscale đó.

Trên điện thoại, mở địa chỉ thử đã duyệt trong cửa sổ riêng tư hoặc hồ sơ trình
duyệt riêng. Cookie không phân biệt cổng, nên dùng cùng hostname với production
trong cùng hồ sơ có thể làm hai phiên đăng nhập thay thế nhau. Không cài PWA thử
đè lên PWA đang học thật.

## Thử 100 thẻ và đo giả lập

Mở `/srs?mode=full`, ôn **5 phiên × 20 thẻ**. Chọn Được/Dễ để thẻ rời hàng đến hạn,
chờ dòng `0 lượt chờ đồng bộ` rồi bấm **Mở phiên tiếp theo**. Dừng bất kỳ lúc nào;
chỉ DB thử và bộ nhớ trình duyệt thử thay đổi. Muốn làm lại, tạo một tên file mới
trong vùng perf và đổi cấu hình instance thử; công cụ không ghi đè file cũ.
Ôn nhanh chỉ có 73 thẻ từ/kanji; không dùng chế độ này cho bài 100 thẻ đủ ba loại.

Sau khi build trong checkout thử, có thể chạy:

```powershell
npm run perf:mobile
```

Script tự tạo DB 100 thẻ tạm trong `data/perf/`, mật khẩu thử ngẫu nhiên trong bộ
nhớ, server loopback trên cổng trống và Chrome headless. Không dùng tài khoản thật,
không mở cổng ra mạng; kết thúc sẽ dừng server và dọn DB tạm của chính lượt đo.
Ngoài các phép đo trang có sẵn, script ôn thật 100 thẻ trong năm phiên, kiểm đủ
100 lượt đã đồng bộ vào DB thử. Báo cáo `data/reports/perf-mobile.json` và `.md`
thêm `srsTransitions`: p50/p95/max của **95 lần chuyển nội phiên**, CPU chậm 4×,
viewport 390×844, DPR 3, Fast 4G. Năm lần kết thúc/tải lại phiên không nằm trong
phân vị. Mốc thời gian bắt đầu tại sự kiện bấm Được, kết thúc khi DOM đổi ID thẻ
và đi qua hai `requestAnimationFrame`; không đo thời gian animation hoàn tất,
không bao gồm thời gian chờ tự động hóa bên ngoài trình duyệt.

Số đo giả lập không chứng minh độ mượt trên điện thoại thật. Giữ nguyên hai tiêu
chí thiết bị trong `docs/features/g1-srs.md`; chỉ đánh dấu sau khi chủ dự án thử
trên máy thật và ghi nhận kết quả.
