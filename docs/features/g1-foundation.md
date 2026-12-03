# Nền tảng: dự án Next.js, đăng nhập, PWA, sao lưu

- **Nhánh:** `g1/foundation`
- **Giai đoạn:** Giai đoạn 1 – MVP (càng sớm càng tốt)
- **Phụ thuộc:** `g0/data-spec`
- **Tài liệu gốc:** Đặc tả v2 mục 13, 14.3; Kế hoạch mục 5.1, 8 (trên Claude: [Đặc tả chức năng v2](https://claude.ai/artifact/4ApVpJNZA9s3311eurPcCX), [Kế hoạch phát triển](https://claude.ai/artifact/HarDe5qR2isfbLRypcAboS), [Lộ trình N5 → N2](https://claude.ai/artifact/5eT7QNEDrNDnXousnhTbHb); chỉ mở được bằng tài khoản Claude của chủ dự án)
- **Giao diện:** theo [thiết kế giao diện học tập](../interface-redesign.md) (`docs/interface-redesign.md`) và prototype `prototype/` hiện hành.

Tài liệu này đọc riêng được: mọi quyết định cần cho nhánh đều nằm ở đây.

## Mục tiêu

Dựng khung ứng dụng mà mọi nhánh Giai đoạn 1 dựa vào: dự án, database, đăng nhập một tài khoản, PWA chạy offline, sao lưu, hiển thị chữ Việt – Nhật chuẩn.

## PR khung đầu tiên

Phạm vi đã thống nhất trước khi chia nhánh: dự án Next.js/React/Tailwind,
lớp đọc DB G0 nguyên schema, bản dịch selected kèm nhãn nguồn/model, đăng nhập
chặn mọi trang nội dung, robots/noindex, khung giao diện + token mới,
`<ViText>`/`<JaText>`, thêm thẻ vào hàng ôn và script kiểm thử.
Mẫu công khai chỉ từ OpenJLPT. Chi tiết API và tiêu chí kiểm thử tại
[`docs/foundation-contracts.md`](../foundation-contracts.md).

PWA/offline, sao lưu, FTS5, cài đặt và triển khai chưa thuộc PR khung này.
Chỉ sau khi khung được kiểm thử và merge mới triển khai đồng thời bốn nhánh
SRS, Từ vựng, Kanji và Ngữ pháp trong thư mục tuyến tương ứng; không sửa schema.

## Chức năng

- [x] Next.js (React) + Tailwind; SQLite qua `node:sqlite` của Node 24 như G0 (tests/content.test.ts, tools/test-app.ts).
- [x] FTS5 cho bước tìm kiếm sau (xác minh 26/11: `src/app/(study)/common-tools/fts5.ts:76-100,387,663-683`, `src/app/(study)/common-tools/repository.ts:95-145`, tuyến `/common-tools/search` tại `src/app/(study)/common-tools/search/page.tsx:77-84` và `/api/common-tools/lookup` tại `src/app/api/common-tools/lookup/route.ts:17-24`, kiểm thử `tests/search-fts5.test.ts:58-209`).
- [x] Dựng token giao diện mới theo `docs/interface-redesign.md`; không mang các token cũ của prototype sang.
- [x] **Đăng nhập:** một tài khoản, mật khẩu hoặc passkey; mọi trang yêu cầu đăng nhập; `robots` chặn công cụ tìm kiếm
- [x] **Triển khai:** VPS nhỏ hoặc máy nhà + Tailscale (không mở cổng ra Internet khi dùng Tailscale)
- [x] **PWA:** cài lên màn hình điện thoại; service worker cache để ôn SRS, xem thẻ, đọc bài đã tải khi offline; đồng bộ khi có mạng (xác minh 03/12: `public/sw.js`, `src/components/offline-manager.tsx`, `src/app/(study)/srs/outbox.ts`, `src/app/(study)/srs/sync.ts`, `src/app/(study)/srs/review-session.tsx`, `tests/offline.test.ts`, `src/app/(study)/srs/browser-check.ts`; hết phiên redirect về `/login` giữ `nihon-srs-outbox`, đăng xuất khi còn lượt chờ hiện cảnh báo chọn đồng bộ trước hoặc bỏ lượt; cài đặt thực tế trên Android/iOS theo dõi riêng ở mục Tiêu chí hoàn thành)
- [x] **Sao lưu:** tự động sao lưu database và bản ghi âm mỗi ngày; nút tải về một file (xác minh 21/11: `tests/backup.test.ts:10-39`, `tools/test-app.ts:183-184`)
- [x] **Cài đặt:** giờ học, ngày shadowing, số thẻ mới/ngày, mức ghi nhớ FSRS, furigana mặc định, giọng TTS, sáng/tối (xác minh 21/11: `tests/preferences.test.ts:10-29`, `tests/srs-settings.test.ts:17-294`, `tools/test-app.ts:177-180`)
- [x] Trang **Nguồn dữ liệu** ghi công theo giấy phép

## Dữ liệu

- Đọc database do `g0/data-import` tạo.

## Quy tắc và ràng buộc

**Chữ tiếng Việt và tiếng Nhật (bắt buộc):**

| Loại chữ | Font |
| --- | --- |
| Tiếng Việt (giao diện, nghĩa, giải thích) | Be Vietnam Pro |
| Tiếng Nhật nội dung | Zen Kaku Gothic New hoặc Noto Sans JP (thiết kế UI hiện dùng Shippori Mincho) |
| Kanji cỡ lớn | Shippori Mincho hoặc Noto Serif JP |
| Tiêu đề, số và giao diện | Be Vietnam Pro |

- **Không dùng font monospace cho chữ tiếng Việt** (không xếp được hai dấu chồng như Ộ).
- Tự lưu font trên máy chủ (không gọi Google Fonts lúc chạy) để PWA hiển thị đúng khi offline.
- Mọi đoạn chữ gắn `lang="vi"` hoặc `lang="ja"`; dòng trộn hai ngôn ngữ tách thành hai phần tử.
- Mọi input tiếng Việt chuẩn hoá NFC.

## Không làm trong nhánh này

- Chức năng học cụ thể (các nhánh g1 khác).

## Tiêu chí hoàn thành

- [x] Đăng nhập được trên điện thoại qua Tailscale hoặc VPS; không đăng nhập thì không xem được trang nào
- [ ] Cài PWA lên màn hình Android và iOS
- [x] Tắt mạng vẫn mở được app và các trang đã cache (xác minh 21/11: `tools/test-app.ts:264-301`)
- [ ] Bộ chữ thử Ộ Ệ Ờ Ữ Ỹ Đ 働 返 直 骨 hiển thị đúng trên Chrome Android, Safari iOS
- [x] Khôi phục được từ file sao lưu

## Câu hỏi còn mở

- Chọn VPS hay máy nhà.
- Dịch vụ thông báo đẩy cho PWA trên iOS (yêu cầu cài PWA lên màn hình).

## Hướng dẫn triển khai và vận hành

Dùng Node 24+, chạy `npm ci` và cấu hình `.env.local` từ `.env.example`.
Đặt `APP_ORIGIN` đúng địa chỉ HTTPS truy cập qua VPS/Tailscale, tạo mật khẩu bằng
`npm run auth:password` và tạo `SESSION_SECRET` riêng cho máy chủ.

**DB production phải có tên tệp `demo.sqlite`, hoặc đặt `NIHON_DB_ROLE=snapshot`.**
Tên `demo.sqlite` chỉ là điều kiện hiện tại của bộ sao lưu, không xác định đây là
dữ liệu mẫu. Khi dùng tên khác, cấu hình rõ trong `.env.local`, ví dụ:

```dotenv
NIHON_DB_PATH=./data/production.sqlite
NIHON_DB_ROLE=snapshot
```

Dùng bản DB riêng cho G1; không trỏ vào DB live của worker G0. Các thư mục backup,
ghi âm, cài đặt và tiến độ phải nằm dưới thư mục chứa DB. Không seed dữ liệu mẫu
lên DB production. Sau khi cấu hình, chạy `npm run build` rồi `npm run start`;
dịch vụ máy chủ cần tự khởi động lại ứng dụng sau khi máy khởi động.

Server đang hoạt động kiểm tra sao lưu mỗi giờ và tạo tối đa một bản cho mỗi ngày
UTC. Để sao lưu cả khi chưa mở trang học, đặt scheduler của máy chủ chạy
`npm run backup:daily` hằng ngày từ thư mục dự án. Lệnh đọc `.env` rồi `.env.local`;
biến môi trường của process được ưu tiên.

Sau khi có bản ngày, tự dọn các archive tên `YYYY-MM-DD.json`: giữ **14 bản ngày
mới nhất**, cộng tối đa **4 bản tuần cũ hơn**, mỗi tuần lấy bản muộn nhất và không
trùng tuần đã có trong nhóm bản ngày. Tuần tính từ Thứ Hai theo UTC. File tạm,
tệp không đúng tên, thư mục, symlink và bản `before-restore-*` được giữ nguyên.
Các bản an toàn trước khôi phục chỉ nên dọn thủ công sau khi xác nhận dữ liệu ổn.

**Giới hạn archive là 128 MiB**, gồm DB, ghi âm và JSON cài đặt/tiến độ. Ghi âm
được mã hóa base64 trong archive nên dung lượng archive lớn hơn tổng file gốc.
Khi tích lũy ghi âm, cần theo dõi kích thước backup và lỗi `BACKUP_TOO_LARGE`;
vượt giới hạn thì tạo/khôi phục archive bị từ chối, không tự bỏ bớt ghi âm.
Một lượt tạo backup thất bại không chạy dọn các bản ngày cũ. Giữ thêm bản sao
ngoài máy chủ và thử khôi phục trên DB riêng trước khi cần phục hồi production.

## Bối cảnh chung (tóm tắt)

- Web học tiếng Nhật **cho riêng một người dùng**, miễn phí, không kinh doanh, **không công khai** (bắt buộc đăng nhập mọi trang).
- Chạy trên VPS nhỏ hoặc máy nhà + Tailscale; dùng chủ yếu trên điện thoại dưới dạng PWA.
- Lộ trình N5 → N2: 87 tuần, bắt đầu 02/11/2026; thi N4 04/07/2027 (tuỳ chọn), N3 05/12/2027, N2 02/07/2028.
- Nhịp ngày đi làm: **ban ngày 5–10 phút Ôn nhanh** (chỉ thẻ từ vựng + kanji, không âm thanh); **buổi tối 45–60 phút** cho bài mới, ngữ pháp, dạng đề JLPT, shadowing.
- Bắt buộc **2 buổi shadowing/tuần** (Thứ Ba, Thứ Năm; Thứ Bảy khuyến khích). Thiếu buổi → khoá bài mới tuần sau; **ôn tập SRS không bao giờ bị khoá**.
- Người dùng là người học, **không biên tập nội dung**: tiếng Việt lấy từ nguồn có sẵn, phần thiếu dùng dịch máy (luôn kèm bản tiếng Anh và nút Báo sai).

## Máy chủ đã chọn: máy nhà + Tailscale

Quyết định ngày 07/11/2026: chạy máy nhà, dùng `tailscale serve` cho HTTPS;
không triển khai TTS mới. Bật HTTPS trong tailnet, chạy ứng dụng production
trên `127.0.0.1:3000`, rồi dùng:

```sh
tailscale serve --bg http://127.0.0.1:3000
tailscale serve status
```

Đặt `APP_ORIGIN` bằng đúng URL HTTPS mà Serve hiển thị, rồi khởi động lại ứng dụng.
Giữ đăng nhập của Nihon Nihon; giới hạn quyền truy cập tailnet cho thiết bị được
phép. HTTPS cần cho PWA và microphone khi mở trên điện thoại. Đối chiếu
[tài liệu Serve chính thức](https://tailscale.com/docs/reference/tailscale-cli/serve).

Sao lưu trong `data/backups/` trên cùng máy **chưa phải bản sao ngoài máy**.
Sau mỗi lần tạo backup thành công, sao chép archive sang máy khác hoặc ổ rời,
kiểm tra checksum của bản sao và định kỳ thử khôi phục trên DB riêng. Không phục
vụ thư mục backup qua Serve. Địa chỉ/ổ đích và quyền truy cập cần được chủ dự án
cấu hình trước khi tự động chép; mã hiện tại chưa tự chọn đích hay xác nhận đã có
bản sao ngoài máy. Các archive có thể chứa ghi âm riêng tư.

Ô tìm kiếm và lối vào Shadowing/Báo sai/Tiến độ thuộc shell dùng chung. Merge
hai nhánh tính năng tương ứng trước khi bật bản shell này; phần entry chỉ chuyển
đến route, không sao chép logic tìm kiếm hay player vào foundation.

## Đối chiếu triển khai và bằng chứng — 2026-11-14

Các dấu tick xác nhận phần code đã chạy qua test/fixture; không thay cho nghiệm thu độ phủ dữ liệu hay benchmark thiết bị. Các mục ghép chỉ hoàn thành một phần vẫn để [ ]. Không đổi tiêu chí/luật học.

- Bằng chứng: `src/core/content.ts`.
- Bằng chứng: `src/core/backup.ts`.
- Bằng chứng: `tools/test-app.ts`.
- Bằng chứng: `tests/backup.test.ts`.
- Bằng chứng: `tools/home-run.ps1`.
- Bằng chứng (2026-11-26): `src/app/(study)/common-tools/fts5.ts:76-100,387,663-683`, `src/app/(study)/common-tools/repository.ts:95-145`, `src/app/(study)/common-tools/search/page.tsx:77-84`, `src/app/api/common-tools/lookup/route.ts:17-24`, `tests/search-fts5.test.ts:58-209` (chỉ mục sidecar SQLite FTS5 trigram `search_fts USING fts5`, giữ nguyên DB G0 chỉ đọc, phục vụ `/common-tools/search` và `/api/common-tools/lookup`).
- Bằng chứng (2026-12-03): `public/sw.js`, `src/components/offline-manager.tsx`, `src/app/(study)/srs/outbox.ts`, `src/app/(study)/srs/sync.ts`, `src/app/(study)/srs/review-session.tsx`, `tests/offline.test.ts`, `src/app/(study)/srs/browser-check.ts` (cache mã hóa AES-GCM `nihon-private-v1` cho trang học/thẻ/bài học/SRS, loại trừ `/api/*`, `/jlpt-daily*`, `/login` và response `Set-Cookie`; hàng đợi IndexedDB `nihon-srs-outbox` tự đồng bộ single-flight chống trùng lặp khi có mạng lại kể cả ngoài `/srs`; đăng xuất khi còn lượt chờ hiện cảnh báo chọn đồng bộ trước hoặc bỏ lượt rồi mới xóa `nihon-srs-outbox` và luôn xóa cache riêng `nihon-private-v1`; hết phiên redirect về `/login` chỉ xóa `nihon-private-v1` và giữ `nihon-srs-outbox` để đồng bộ sau khi đăng nhập lại).

Next/React/Tailwind/SQLite đã chạy; FTS5 chưa có. PWA cold-offline SRS/outbox đã kiểm ở tools/test-app.ts, chưa bao phủ đọc bài offline. Có code/script sao lưu hằng ngày và download/restore; chưa nghiệm thu lịch backup production nên mục tự động còn để trống. Settings lưu các trường nhưng retention FSRS chưa nối scheduler (vẫn90%); không tick cả mục ghép. Cài PWA/font trên cả hai hệ điện thoại chưa có đủ chứng cứ thiết bị.
# Wasoku visual foundation

The server selects morning/day/sunset/night in Asia/Ho_Chi_Minh and writes the
period into the initial HTML. System appearance follows that clock; saved light
and dark preferences remain optional surface overrides. Motion is a validated,
persisted preference; device reduced motion always takes precedence.

The Japanese-only town signage is original inline SVG; its crop on small screens
keeps the street readable. Canvas particles stop in hidden tabs and are capped
at 30fps. The app adds no animation dependency or mockup learner records.
`src/app/(study)/appearance/browser-check.ts` checks both widths for four server
instants; screenshots stay in gitignored `data/private/wasoku-phase1`.


Wasoku GĐ3: giao diện pixel được đưa vào các route còn lại, tiêu đề chức năng tiếng Việt, bộ lọc/thẻ/biểu mẫu theo bốn thời điểm. Mọi thống kê và bài học tiếp tục đọc từ app. Font local được subset lại từ corpus public và chữ trong source. Route enter 200ms, thẻ 250ms bằng opacity/transform; công tắc hoặc prefers-reduced-motion tắt hiệu ứng. Kanji giữ điều khiển từng nét, dùng opacity thay dash animation và hiện ngay khi tắt chuyển động. Không thêm dependency.
Browser appearance kiểm 19 màn hình x 4 thời điểm x 390/1440, cả chữ điều khiển và placeholder, không tràn ngang/không gọi ngoài, bản đồ mở tuần, SRS đủ 15 thẻ, menu và reduced motion. Các browser-check nghiệp vụ cũ tiếp tục chạy, gồm JLPT đủ 10 câu. Ảnh và log nằm trong data/private/wasoku-phase3 và data/reports (gitignored).
