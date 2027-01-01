# Báo cáo rà soát giao diện điện thoại (Mobile UI Audit)

- **Ngày rà soát:** 2026-12-19
- **Gốc đo (baseline):** `origin/master` `7d6a24f` (chưa sửa code)
- **Dữ liệu chạy:** dữ liệu demo/fixture tổng hợp (`tools/seed-demo.ts`, `fixtureCatalog`, `fixtureBank`); không dùng DB thật hay dữ liệu học riêng tư.
- **Công cụ:** Playwright Chromium (`deviceScaleFactor: 3`, `isMobile: true`, `hasTouch: true`, `reducedMotion: 'reduce'`) trên 2 khung:
  - `360×780` (Android tầm trung)
  - `390×844` (iPhone)
- **Phạm vi quét:** toàn bộ 24 trang trong `src/app/(study)/**/page.tsx` và `src/app/login/page.tsx` (kèm `/srs?mode=quick`, hộp thoại điều hướng `Tất cả`, và lượt đo trạng thái có dữ liệu hoạt động cho `/srs`, `/jlpt-daily`, `/vocab/lesson`, `/vocab/lesson/kanji`).
- **Ảnh chụp gốc (không commit):** lưu tại `data/reports/mobile-ui-audit-2026-12-19/` (đã nằm trong `.gitignore`).

## Tóm tắt nhanh theo tiêu chí đo trên baseline `7d6a24f`

| Tiêu chí | Kết quả đo ở 360×780 & 390×844 |
| --- | --- |
| Tràn ngang (`scrollWidth > innerWidth`) | 0 trang tràn ngang toàn tài liệu ở dữ liệu demo, nhưng lớp chung thiếu `overflow-x: clip` và vỏ cuộn cho bảng rộng; ở vùng chuyển tiếp 761–800px `.app-shell` bị đè `padding-left` bởi luật dòng 905. |
| Vùng bấm `< 44×44 px` | Lỗi chung mọi trang học: link `Báo sai` trong `.shared-tool-links` rộng `43.3×44 px`. Lỗi riêng route: link trong `.timeline` (`/today-roadmap`, 15 mục `14×18–42×18 px`), checkbox ở `/settings`, `/common-tools/settings`, `/kanji`, `/vocab`, `/today-roadmap`, nút từ ngắn ở `/shadowing` (`42×44 px`), link ngắn ở `/vocab` (`25×44 px`), `/grammar/[id]` (`28×18 px`), `/common-tools/search` (`40×44 px` và link nguồn `18 px`). |
| Input / select / textarea `< 16 px` | 2 route bị lỗi iOS tự phóng to: `/shadowing` (3 `<select>` = `12.8 px`) và `/today-roadmap` (1 `<select>` + 2 `<input>` = `13.6 px`) do kế thừa `font: inherit` từ `label` mà `globals.css` chưa khóa `font-size >= 16px` cho ô nhập. |
| Chữ thân `< 14 px` | Phổ biến ở cả lớp dùng chung (`topbar`, `shared-tools`, `.page-heading > p`, `.mobile-navigation`, `.page-footer`, `.meaning`, `.today-link p`: `9–13 px`) lẫn các route (bảng tiến độ `11 px`, dự báo 7 ngày SRS `8–10 px`, nhãn phụ `10–12 px`). |
| `100vh` thay cho `100dvh`/`svh` | Không phát hiện `100vh` đứng riêng lẻ; `globals.css` dùng `100svh` thiếu chuỗi fallback `100vh` → `100dvh`. |
| Safe-area (`env(safe-area-inset-*)`) | **Mất `safe-area-inset-top`** trên mọi trang học ở `<= 760px` do `globals.css:917` ghi đè `.topbar { padding: 12px 17px }` lên dòng 723; `.mobile-navigation` thiếu `safe-area-inset-left/right`; `/login` `.clock` thiếu `safe-area-inset-top/right`. |
| `:hover` dính khi chạm | `globals.css` và `motion.css` đã bọc `@media (hover: hover) and (pointer: fine)`; nhưng 2 route chưa bọc: `grammar.module.css:60-65` và `shadowing.module.css:1,79`. |
| Vùng ngón cái & điều hướng | `.topbar` (`71 px`) + `.shared-tools` (`159 px`) chiếm `230 px` (~30% màn hình `360×780`) trên mọi trang học, cộng khung pixel `432 px` đẩy toàn bộ nút hành động chính xuống `y = 948–1557 px`. Hộp thoại `Tất cả` dính mép trên (`top: 0`), nút `Đóng` ở `y = 22..78 px` ngoài tầm ngón cái và cắt mục cuối. |
| Bảng / khối rộng | Bảng "Độ phủ nội dung" ở `/common-tools/progress` chữ `11 px` và chưa có khung cuộn ngang an toàn khi mở rộng cột. |

---

## 10 lỗi nặng nhất (xếp theo mức độ ảnh hưởng trên điện thoại)

| # | Trang | Khung | Lỗi | Mức | File:dòng nghi gây ra | Phạm vi xử lý |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Mọi trang `(study)` | 360×780, 390×844 | Thanh `.topbar` (71 px) + `.shared-tools` (159 px) chiếm cố định 230 px đầu màn hình kết hợp khung cảnh pixel 432 px, đẩy mọi nút hành động chính xuống sâu ngoài màn hình đầu (`/` y=1213, `/srs` "Hiện đáp án" y=1334, `/jlpt-daily` "Kiểm tra đáp án" y=1501). | cao | `src/components/shell.tsx:33-59`, `src/app/globals.css:3-11,917`, `src/components/pixel-scenes/scene.module.css:3`, `src/components/pixel-scenes/engine.js:44` | Lớp chung thu gọn chrome (PR này) + cân chỉnh scale cảnh pixel ở PR riêng |
| 2 | Mọi trang `(study)` | 360×780, 390×844 | Mất `env(safe-area-inset-top)` trên `.topbar` ở màn `<= 760px` (`padding: 12px 17px` ghi đè dòng 723), khiến tiêu đề và nút Cài đặt/Đăng xuất bị tai thỏ/Dynamic Island che khi mở dạng PWA (`viewportFit: cover`). | cao | `src/app/globals.css:723,917` | Lớp chung (PR này) |
| 3 | Mọi trang `(study)` (menu `Tất cả`) | 360×780, 390×844 | Hộp thoại `dialog.all-navigation` mở dính mép trên cùng (`top: 0`, rộng 328/358 px), nút `Đóng` nằm sát tai thỏ (`y = 22..78 px`) ngoài tầm ngón cái, không đóng khi chạm nền, danh sách 1 cột dài bị cắt mục `Cài đặt` / `Nguồn dữ liệu`. | cao | `src/components/nav.tsx:55`, `src/app/globals.css:909,917` | Lớp chung (PR này) |
| 4 | `/shadowing` | 360×780, 390×844 | 3 ô `<select>` (Tốc độ, Lặp đoạn, Phụ đề) có `font-size: 12.8 px` (< 16 px) do `font: inherit` từ `label`, gây iOS Safari tự phóng to màn hình khi chạm chọn. | cao | `src/app/(study)/shadowing/shadowing.module.css:1`, `src/app/globals.css:907` | Chặn zoom ở lớp chung (PR này) + dọn route sau |
| 5 | `/today-roadmap` | 360×780, 390×844 | 1 `<select>` và 2 `<input>` trong form ghi nhận shadowing có `font-size: 13.6 px` (< 16 px), gây iOS Safari tự phóng to khi chạm. | cao | `src/app/(study)/today-roadmap/today.module.css:1`, `src/app/globals.css:907` | Chặn zoom ở lớp chung (PR này) + dọn route sau |
| 6 | `/today-roadmap` | 360×780, 390×844 | 15 liên kết từ/kanji/ngữ pháp trong danh sách tuần (`.timeline li a`) chỉ có vùng bấm `14×18 px` đến `42×18 px` (< 44×44 px), rất dễ bấm trượt bằng ngón tay. | cao | `src/app/(study)/today-roadmap/today.tsx:61`, `src/app/(study)/today-roadmap/today.module.css:1` | Route riêng (PR sau) |
| 7 | `/shadowing` | 360×780, 390×844 | 2 luật `:hover` (`.wordToken:hover`, `.makerTagRemove:hover`) không bọc trong `@media (hover: hover) and (pointer: fine)` → dính nền highlight sau khi chạm tra từ; nút token ngắn (`ます`) rộng `42×44 px` (< 44 px). | cao | `src/app/(study)/shadowing/shadowing.module.css:1,79` | Route riêng (PR sau) |
| 8 | `/grammar`, `/grammar/[id]` | 360×780, 390×844 | 3 selector `:hover` (`.card a:hover`, `.relatedCard:hover`, `.confusableLink:hover`) không bọc trong `@media (hover: hover) and (pointer: fine)` → dính trạng thái hover; liên kết mẫu dễ nhầm (`〜を`, `〜は`) trên `/grammar/[id]` chỉ `28×18 px`. | vừa | `src/app/(study)/grammar/grammar.module.css:60-65`, `src/app/(study)/grammar/[id]/page.tsx` | Route riêng (PR sau) |
| 9 | Mọi trang `(study)` | 360×780, 390×844 | Liên kết `Báo sai` trong `.shared-tool-links` có kích thước `43.3×44 px` (< 44×44 px); nhiều chữ thân/mô tả lớp chung chỉ `10–13 px` (`.page-heading > p` 12 px, `.meaning` 13 px, `.today-link p` 12 px, `.mobile-navigation` 10 px, `.page-footer` 11 px). | vừa | `src/components/shell.tsx:56`, `src/app/globals.css:5,9,301,424,755,906,917,923` | Lớp chung (PR này) |
| 10 | `/srs`, `/srs?mode=quick` | 360×780, 390×844 | Lưới "Dự báo 7 ngày" chia cứng 7 cột trên 360 px làm chữ `"thẻ"` co còn `8 px` và nhãn ngày `9–10 px`; `PixelScene` đặt trên cả tiêu đề và thẻ ôn đẩy nút "Hiện đáp án" xuống rất xa. | vừa | `src/app/(study)/srs/srs.module.css:23,27-28`, `src/app/(study)/srs/page.tsx` | Giảm chiều cao cảnh ở lớp chung (PR này) + sửa lưới dự báo ở route sau |

---

## Bảng chi tiết lỗi theo từng trang (360×780 và 390×844)

### A. Lớp dùng chung (áp dụng cho mọi trang `(study)` và khung ứng dụng)

| Trang | Khung | Lỗi | Mức | File:dòng nghi gây ra |
| --- | --- | --- | --- | --- |
| Mọi trang `(study)` | 360×780, 390×844 | `.topbar` (71 px) + `.shared-tools` (159 px) chiếm 230 px cố định đầu trang, đẩy nội dung chính và CTA xuống dưới nếp gấp. | cao | `src/components/shell.tsx:33-59`, `src/app/globals.css:3-11,917` |
| Mọi trang `(study)` | 360×780, 390×844 | `.topbar` mất `env(safe-area-inset-top)` và `safe-area-inset-left/right` ở `<= 760px` do dòng 917 ghi đè dòng 723. | cao | `src/app/globals.css:723,917` |
| Mọi trang `(study)` | 360×780, 390×844 | `dialog.all-navigation` mở ở góc trên trái (`top: 0`), nút `Đóng` nằm sát tai thỏ (`y = 22..78 px`), không đóng khi chạm backdrop, thiếu `safe-area-inset-bottom`, cắt 2 mục cuối. | cao | `src/components/nav.tsx:55`, `src/app/globals.css:909,917` |
| Mọi trang `(study)` | 360×780, 390×844 | `globals.css` chưa bảo vệ `font-size >= 16px` cho `input`, `select`, `textarea` trong `#main` trên mobile, để lọt ô nhập `< 16px` gây tự phóng to trên iOS. | cao | `src/app/globals.css:907` |
| Mọi trang `(study)` có `PixelScene` | 360×780, 390×844 | Khung cảnh pixel học tập cao cố định `432 px` (`scale=2` gán trực tiếp qua `host.style.height` tại `engine.js:44`, > 55% chiều cao màn hình 360×780), đẩy nút chính xuống xa. | cao | `src/components/pixel-scenes/scene.module.css:3`, `src/components/pixel-scenes/engine.js:44` |
| Mọi trang `(study)` | 360×780, 390×844 | Link `Báo sai` trong `.shared-tool-links` rộng `43.3 px` (< 44 px). | vừa | `src/components/shell.tsx:56`, `src/app/globals.css:9,906` |
| Mọi trang `(study)` | 360×780, 390×844 | Chữ thân và nhãn điều hướng dùng chung nhỏ hơn 14 px: `.page-heading > p` (12 px), `.shared-search-label` (12 px), `.shared-tool-links` (12 px), `.topbar-links` (12 px), `.meaning` (13 px), `.today-link p` (12 px), `.mobile-navigation` (10 px), `.page-footer` (11 px). | vừa | `src/app/globals.css:5,9,301,424,755,917,920,923,929` |
| Mọi trang `(study)` | 360×780, 390×844 | `.mobile-navigation` thiếu `safe-area-inset-left/right`; vùng chuyển tiếp `761–800px` bị `.app-shell { padding: 0 0 0 var(--sidebar-width) }` ở dòng 905 đè lên luật `max-width: 800px` ở dòng 684. | vừa | `src/app/globals.css:684,905,917` |
| Mọi trang `(study)` | 360×780, 390×844 | `layout.tsx` đặt cứng `themeColor: '#F7F6F1'` nên khi dùng giao diện đêm/hoàng hôn/ban ngày thanh trạng thái điện thoại vẫn trắng chói. | vừa | `src/app/layout.tsx:25-30` |
| Mọi trang | 360×780, 390×844 | Thiếu `-webkit-tap-highlight-color: transparent` và `touch-action: manipulation` cho `select, textarea, summary, label`; `min-height: 100svh` thiếu fallback `100vh` → `100dvh`; thiếu `overflow-x: clip` và bảo vệ `max-width: 100%` chống tràn ngang ở lớp chung. | thấp | `src/app/globals.css:16-39,145,248,531,720,917` |

### B. Lỗi riêng từng route (CHƯA sửa trong PR `naetoru/mobile-ui-shell` — dùng để chia PR sau)

| Trang | Khung | Lỗi | Mức | File:dòng nghi gây ra |
| --- | --- | --- | --- | --- |
| `/login` | 360×780, 390×844 | `.clock` đặt cố định `top: 12px; right: 12px` thiếu `env(safe-area-inset-top)` / `safe-area-inset-right` (nguy cơ bị tai thỏ/Dynamic Island che); `.clock` 12 px và `.note` 10 px (< 14 px). | vừa | `src/app/login/login.module.css:10,14` |
| `/` (`(study)/page.tsx`) | 360×780, 390×844 | Nhiều nhãn phụ nhỏ 9–13 px (`eyebrow` 9–10 px, `.stat-card small` 10 px, `.today-link p` 12 px); nút "Bắt đầu ôn nhanh →" bị đẩy xuống `y = 1213 px` do chrome + PixelScene. | vừa | `src/app/(study)/page.tsx:15-28`, `src/app/globals.css:923` |
| `/today-roadmap` | 360×780, 390×844 | 1 `<select>` + 2 `<input>` có `font-size: 13.6 px` (< 16 px); 15 link inline trong `.timeline li a` chỉ `14×18–42×18 px` (< 44×44 px); checkbox `.confirm input` `20×44 px`; chữ phụ 11–13.1 px (`count small`, `slots span`, `taskList p`, `legend`). | cao | `src/app/(study)/today-roadmap/today.module.css:1,6`, `src/app/(study)/today-roadmap/today.tsx:61`, `src/app/(study)/today-roadmap/roadmap-map.module.css:5-6` |
| `/srs`, `/srs?mode=quick` | 360×780, 390×844 | Lưới "Dự báo 7 ngày" chia 7 cột khiến chữ `"thẻ"` chỉ `8 px`, nhãn ngày `9–10 px`; `PixelScene` đặt trên `RouteHeading` đẩy nút "Hiện đáp án" xuống `y = 1334 px` (`1387 px` ở chế độ ôn nhanh); `.cardTop` 10 px, `.hint`/`.note` 12 px. | vừa | `src/app/(study)/srs/srs.module.css:23,27-28`, `src/app/(study)/srs/page.tsx` |
| `/vocab` | 360×780, 390×844 | Checkbox `.savedFilter input` kích thước `13×17 px` (360) / `14.6×17 px` (390); link từ 1 chữ (`本`) chỉ rộng `25×44 px`; nút "Học 5 từ mới →" ở `y = 948 px`; nhãn lọc/meta 10–12 px. | vừa | `src/app/(study)/vocab/vocab.module.css:16,44-48,61,68`, `src/app/(study)/vocab/page.tsx` |
| `/vocab/[id]` | 360×780, 390×844 | Chữ `.romaji` 11 px, `.muted` 12 px, `.source-label` 10 px, `.partOfSpeech` 12 px (< 14 px). | thấp | `src/app/(study)/vocab/vocab.module.css:61,150-169` |
| `/vocab/lesson`, `/vocab/lesson/kanji` | 360×780, 390×844 | Khi bị khóa bài mới (chưa đủ shadowing), trang trả HTTP 423 không có khung điều hướng; khi mở khóa, chữ mô tả/chú thích 12–13 px và CTA nằm ở `y = 695–815 px` ở 360×780. | thấp | `src/app/(study)/vocab/lesson/lesson.module.css:4,61,76,105,179` |
| `/vocab/notebook` | 360×780, 390×844 | `.notebookNote` 12 px, `.notebookCount` 11 px, `.notebookFilter` 12 px (< 14 px); CTA "Mở Shadowing" ở `y = 1014 px` (360) / `942 px` (390). | thấp | `src/app/(study)/vocab/vocab.module.css:269-297,507-513` |
| `/kanji` | 360×780, 390×844 | 4 checkbox chọn bộ thủ có vùng `<input>` `13×13 px` (< 44×44 px); nút "Tìm chữ" ở `y = 1134 px`; chữ `.field` / `.missing` 12 px. | vừa | `src/app/(study)/kanji/kanji.module.css:14,33-59,119`, `src/app/(study)/kanji/page.tsx` |
| `/kanji/[character]` | 360×780, 390×844 | Link `.back` 12 px, nút `.speak` chữ 12 px, `.voiceNote` 11 px, `.report summary` `min-height: 36px` và chữ 11 px. | thấp | `src/app/(study)/kanji/kanji.module.css:183,269,284,474` |
| `/grammar` | 360×780, 390×844 | `.card a:hover`, `.relatedCard:hover`, `.confusableLink:hover` thiếu `@media (hover: hover) and (pointer: fine)` (dính hover); nút "Tìm" ở `y = 1067 px`; nhãn/meta 10–12 px. | vừa | `src/app/(study)/grammar/grammar.module.css:14,37-65` |
| `/grammar/[id]` | 360×780, 390×844 | Dính `:hover` như `/grammar`; link mẫu liên quan/dễ nhầm (`〜を`, `〜は`) kích thước `28×18 px` (< 44×44 px); nhãn công thức `.formulaTag` 10 px, `.formulaLegendItem` 11 px, `.help` 12 px; nút "Kiểm tra" bài tập ở cuối trang (`y = 3251 px`). | vừa | `src/app/(study)/grammar/grammar.module.css:43,60-65`, `src/app/(study)/grammar/[id]/page.tsx` |
| `/shadowing` | 360×780, 390×844 | 3 `<select>` `font-size: 12.8 px` (< 16 px); `.wordToken:hover` và `.makerTagRemove:hover` thiếu `@media (hover: hover)`; nút token ngắn (`ます`) rộng `42×44 px`; hộp `.shortcuts` (phím tắt bàn phím) chiếm chỗ trên điện thoại; 5 nút phát chồng dọc đẩy CTA xuống sâu (`y = 948`, `1867`, `3264 px`); nhãn phụ 11–12.8 px. | cao | `src/app/(study)/shadowing/shadowing.module.css:1,79`, `src/app/(study)/shadowing/player.tsx` |
| `/jlpt`, `/jlpt-daily` | 360×780, 390×844 | 4 `<input type="radio">` kích thước `13×13 px` (đã có `<label class="option">` cao ≥ 56 px bao ngoài); `PixelScene` đặt trên câu hỏi đẩy nút "Kiểm tra đáp án" xuống `y = 1501 px`; `.meta` 11 px, `.letter` 12 px, `.source` 11 px. (Ghi chú: `/jlpt-daily/official` trả 404 trong fixture demo khi chưa nạp gói đề chính thức.) | vừa | `src/app/(study)/jlpt-daily/jlpt.module.css:1-2`, `src/app/(study)/jlpt-daily/page.tsx` |
| `/common-tools` | 360×780, 390×844 | Chỉ chịu các lỗi lớp chung (chrome 230 px, safe-area top, `Báo sai` 43.3 px, chữ mô tả 12 px). | thấp | `src/app/(study)/common-tools/tools.module.css:13,23` |
| `/common-tools/search` | 360×780, 390×844 | Link kết quả ngắn (`学生`) rộng `40×44 px`; 3 link ghi công nguồn (`JMdict`, `tu-dien-nhat-viet`, `CC BY-SA 4.0`) cao `18 px` (< 44×44 px); nút "Tìm kiếm" ở `y = 698..753 px` (chạm mép thanh điều hướng đáy ở 360×780). | vừa | `src/app/(study)/common-tools/search/page.tsx:239-248`, `src/app/(study)/common-tools/tools.module.css:13` |
| `/common-tools/progress` | 360×780, 390×844 | Bảng "Độ phủ nội dung" đặt `font-size: 11px` trên mobile (`@media(max-width:700px)`) và không có vỏ cuộn ngang (`overflow-x: auto`) khi cột rộng. | vừa | `src/app/(study)/common-tools/tools.module.css:8,13,23` |
| `/common-tools/reports` | 360×780, 390×844 | Chịu các lỗi lớp chung (chrome 230 px, safe-area top, chữ mô tả 12 px). | thấp | `src/app/(study)/common-tools/tools.module.css:13` |
| `/common-tools/settings`, `/settings` | 360×780, 390×844 | 10 ô checkbox có kích thước `<input>` `20×20 px` trên `/settings` (và bị kéo dẹt `264×20 px` trên `/common-tools/settings` do thiếu style `.settings-form`); chữ `<small>` hướng dẫn `9.6–11.2 px`; nút "Lưu cài đặt" ở cuối form dài (`y = 2610–2761 px`, cần nút lưu nổi/dễ chạm ở PR riêng cho settings). | vừa | `src/app/(study)/settings/settings-form.tsx`, `src/app/(study)/common-tools/settings/page.tsx`, `src/app/globals.css:895,929` |
| `/sources` | 360×780, 390×844 | Chữ `.source-footnote` 12 px, `.level` 10 px, `.text-link` 13 px (< 14 px). | thấp | `src/app/globals.css:410,503,928` |

---

## Đề xuất chia PR cho phần còn lại sau `naetoru/mobile-ui-shell`

1. **PR route `/today-roadmap`:** sửa `.timeline li a` lên `min-height: 44px; min-width: 44px; display: inline-flex; align-items: center`, chuẩn hóa `.form input/select` (`16px`) và checkbox `.confirm input`, tăng cỡ chữ mô tả lên `>= 14px`.
2. **PR route `/shadowing`:** bọc `:hover` trong `@media (hover: hover) and (pointer: fine)`, sửa `.options select` `font-size: 16px`, tăng `min-width: 44px` cho `.wordToken`, ẩn/thu gọn hộp phím tắt bàn phím trên thiết bị cảm ứng (`@media (hover: none)`), gom nút điều khiển phát thành 2 cột gọn trên mobile.
3. **PR route `/srs` & `/jlpt-daily`:** chỉnh lưới "Dự báo 7 ngày" trên `/srs` (cuộn ngang hoặc 4+3 cột để chữ ≥ 12–14 px), tối ưu khoảng cách/vị trí khung cảnh hoặc thứ tự khối trên mobile để thẻ ôn/câu hỏi xuất hiện ngay đầu màn hình.
4. **PR route `/grammar`, `/kanji`, `/vocab`, `/common-tools`, `/settings`, `/login`:** bọc `:hover` trong `grammar.module.css`, tăng vùng bấm link inline/checkbox/radio, thêm vỏ cuộn ngang và cỡ chữ `>= 13–14px` cho bảng tiến độ ở `tools.module.css`, thêm `env(safe-area-inset-top/right)` cho `.clock` trên `/login`.
