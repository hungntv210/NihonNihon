# Ngữ pháp cơ bản (trang mẫu câu + bài tập buổi tối)

- **Nhánh:** `g1/grammar`
- **Giai đoạn:** Giai đoạn 1 – MVP (càng sớm càng tốt)
- **Phụ thuộc:** `g1/foundation`, `g0/data-import`
- **Tài liệu gốc:** Đặc tả v2 mục 8 (trên Claude: [Đặc tả chức năng v2](https://claude.ai/artifact/4ApVpJNZA9s3311eurPcCX), [Kế hoạch phát triển](https://claude.ai/artifact/HarDe5qR2isfbLRypcAboS), [Lộ trình N5 → N2](https://claude.ai/artifact/5eT7QNEDrNDnXousnhTbHb); chỉ mở được bằng tài khoản Claude của chủ dự án)
- **Giao diện:** theo [thiết kế giao diện học tập](../interface-redesign.md) (`docs/interface-redesign.md`) và prototype `prototype/` hiện hành.

Tài liệu này đọc riêng được: mọi quyết định cần cho nhánh đều nằm ở đây.

## Mục tiêu

Mỗi tối học 1–2 mẫu ngữ pháp và làm bài tập ngay; 403 mẫu N5–N2 từ OpenJLPT.

## Chức năng

- [x] Trang mẫu câu: tên mẫu, nghĩa tiếng Việt, cấp
- [x] Công thức nối dạng khối màu (V-て + いく) (xác minh 21/11: `src/app/(study)/grammar/formula.ts:1-327`, `src/app/(study)/grammar/[id]/page.tsx:75-122`, `src/app/(study)/grammar/grammar.test.ts:202-313`)
- [x] 2–3 câu ví dụ có furigana, audio, bản dịch; phần mẫu câu được tô màu
  - Xác minh 29/11/2026 qua `tools/report-grammar-highlight.mjs` và `tools/report-content-gaps.mjs` (chỉ đọc) trên bản sao DB production (`37f69eb026ba88547b0c522a13dfb39d02279cb7d401125e745203d86e5a7a24`) + supplement hiện hành (`d160b51ffeeabfaa27715a5a4a698e2faf52633cdc9cedba9bb510a566720c6d`): 403/403 mẫu N5–N2 có đúng 3 ví dụ (1.209 ví dụ = 1.136 cũ + 73 supplement), 1.209/1.209 có vùng tô màu hợp lệ (0 chưa tô, 0 lệch; 49/49 `highlights` cố định hợp lệ), 1.209/1.209 đủ furigana + bản dịch tiếng Việt + bản tiếng Anh (403/403 mẫu có ≥2 và đủ 3/3 ví dụ hoàn chỉnh, 0 mẫu thiếu). Audio TTS tiếng Nhật (`ja-JP`, không tự phát) render nút `<Speak text={example.japanese} />` cho mọi câu ví dụ tại `src/app/(study)/grammar/[id]/page.tsx:206-235` (`:233`) và `src/app/(study)/grammar/speak.tsx:4-49`; kiểm tra phát audio trên điện thoại thật chuyển sang checklist thiết bị.
- [x] Ghi chú phân biệt mẫu dễ nhầm, có link sang mẫu kia (xác minh 22/11: `src/app/(study)/grammar/confusables.ts:1-273`, `src/app/(study)/grammar/repository.ts:154`, `src/app/(study)/grammar/[id]/page.tsx:163-191`, `tests/grammar-confusables.test.ts`, `tests/grammar-ticks.test.ts`; DB G0 đóng băng: 158/403 mẫu có ghi chú dễ nhầm, 202 link sang mẫu còn hoạt động, 0 link hỏng)
- [x] Câu trong clip shadowing có dùng mẫu này (nếu có) (xác minh 22/11: `src/app/(study)/grammar/repository.ts:60-61,148-153`, `src/app/(study)/grammar/[id]/page.tsx:255-270`, `src/app/(study)/shadowing/query.ts:13-33`, `tests/grammar-ticks.test.ts`; sửa lệch 1 câu ở `?segment=` sang 1-based để mở đúng clip & câu, ẩn link khi clip/câu bị tắt hoặc xoá; DB G0 đóng băng có 0/403 mẫu do chưa nạp clip riêng)
- [x] Bài tập **chọn đáp án** (dạng 文法 JLPT)
- [x] Bài tập **sắp xếp câu ★** (kéo 4 mảnh)
- [x] Bài tập sinh từ câu ví dụ OpenJLPT

## Dữ liệu

- OpenJLPT grammar (pattern, meaning, formation, examples, notes); IRODORI tiếng Việt cho sơ cấp nếu có, còn lại dịch máy kèm tiếng Anh.

## Quy tắc và ràng buộc

- Giải thích tiếng Việt luôn kèm bản tiếng Anh gốc.

## Không làm trong nhánh này

- Bài tập chia dạng, phân biệt cặp, thẻ SRS ngữ pháp (`g2/grammar-advanced`).

## Tiêu chí hoàn thành

- [x] 403 mẫu N5–N2 có trang đầy đủ (xác minh 21/11: 403/403 trên DB G0 đóng băng, `src/app/(study)/grammar/grammar.test.ts:63-75`)
- [x] Mỗi mẫu có ít nhất 3 câu bài tập mỗi dạng
  - Xác minh 28/11/2026 qua `tools/report-content-gaps.mjs` (chỉ đọc) trên DB production hiện tại cùng bản supplement `fd5712e1004e87f44e8d1804fd841d26293f3625ee1f33efe459b1e73ecc1921` và bản hiện hành `b5ac3e4e180bf8b237a83cbd813c19b7d6258ebdc4dd624843e2c78242cae6bf`: đủ 403/403 mẫu N5–N2, chọn đáp án hiệu lực 1.209 (`fewerThanThreeChoice` 152 → 0, `choiceShortfall` 342 → 0 so với bản trước `4762cf330e543be337d59bfcd162f314ece8bfcc4dcc2021f31bcf2db87f83f5`), sắp xếp câu hiệu lực 1.209 (`fewerThanThreeOrdering` 0, `orderingShortfall` 0).

## Câu hỏi còn mở

- Có dùng giải thích IRODORI tiếng Việt hay không (chờ file).

## Bối cảnh chung (tóm tắt)

- Web học tiếng Nhật **cho riêng một người dùng**, miễn phí, không kinh doanh, **không công khai** (bắt buộc đăng nhập mọi trang).
- Chạy trên VPS nhỏ hoặc máy nhà + Tailscale; dùng chủ yếu trên điện thoại dưới dạng PWA.
- Lộ trình N5 → N2: 87 tuần, bắt đầu 02/11/2026; thi N4 04/07/2027 (tuỳ chọn), N3 05/12/2027, N2 02/07/2028.
- Nhịp ngày đi làm: **ban ngày 5–10 phút Ôn nhanh** (chỉ thẻ từ vựng + kanji, không âm thanh); **buổi tối 45–60 phút** cho bài mới, ngữ pháp, dạng đề JLPT, shadowing.
- Bắt buộc **2 buổi shadowing/tuần** (Thứ Ba, Thứ Năm; Thứ Bảy khuyến khích). Thiếu buổi → khoá bài mới tuần sau; **ôn tập SRS không bao giờ bị khoá**.
- Người dùng là người học, **không biên tập nội dung**: tiếng Việt lấy từ nguồn có sẵn, phần thiếu dùng dịch máy (luôn kèm bản tiếng Anh và nút Báo sai).

## Đối chiếu triển khai và bằng chứng — 2026-11-14

Các dấu tick xác nhận phần code đã chạy qua test/fixture; không thay cho nghiệm thu độ phủ dữ liệu hay benchmark thiết bị. Các mục ghép chỉ hoàn thành một phần vẫn để [ ]. Không đổi tiêu chí/luật học.

- Bằng chứng: `src/app/(study)/grammar/grammar.test.ts`.
- Bằng chứng: `src/app/(study)/grammar/browser-check.ts`.
- Bằng chứng (2026-11-22): `tests/grammar-confusables.test.ts` và `tests/grammar-ticks.test.ts` — xác minh ghi chú phân biệt mẫu dễ nhầm (158/403 mẫu trên DB G0 đóng băng, 202 link = 124 chiều đi + 78 chiều đến, 0 link hỏng) và liên kết câu trong clip shadowing (`grammarClipHref` truyền `?segment=` 1-based khớp `resolveShadowingSelection`, không phát link khi clip/câu bị tắt hoặc đã xoá; DB G0 đóng băng có 0/403 mẫu vì chưa nạp clip riêng).
- Bằng chứng (2026-11-27): `src/app/(study)/grammar/highlight.ts`, `src/app/(study)/grammar/[id]/page.tsx`, `tools/report-grammar-highlight.mjs`, `tests/grammar-highlight.test.ts` — rà soát đọc-only toàn bộ 403 mẫu / 1.209 ví dụ N5–N2 (1.136 cũ + 73 supplement; 49/49 `highlights` cố định hợp lệ, 0 lệch); nâng độ phủ tô màu phía server từ 658/1.209 (54,4%; 548 chưa tô, 3 lệch) lên 1.209/1.209 (100%; 0 chưa tô, 0 lệch) không tăng JS client. Kiểm tra thiếu bài tập qua `tools/report-content-gaps.mjs` trên cùng snapshot và hai bản supplement: trước gói ngữ pháp v4 (`513b022fdc14`) thiếu choice ở 247/403 mẫu (thiếu 542 câu) và ordering ở 58/403 mẫu (thiếu 74 câu); sau gói ngữ pháp v4 (`4762cf330e54`) ordering đạt 0/403 thiếu (0 câu), còn choice thiếu ở 152/403 mẫu (N5 0, N4 47, N3 53, N2 52; tổng thiếu 342 câu). Giữ nguyên `[ ]` ở mục ví dụ/audio (chưa xác minh phát audio thiết bị thật) và mục đủ 3 bài mỗi dạng.
- Bằng chứng (2026-11-28): chạy chỉ đọc `tools/report-content-gaps.mjs` trên DB production hiện tại cùng bản supplement `fd5712e1004e87f44e8d1804fd841d26293f3625ee1f33efe459b1e73ecc1921` và bản hiện hành `b5ac3e4e180bf8b237a83cbd813c19b7d6258ebdc4dd624843e2c78242cae6bf` (so với bản trước `4762cf330e543be337d59bfcd162f314ece8bfcc4dcc2021f31bcf2db87f83f5`): 403/403 mẫu N5–N2 có 1.209 ví dụ (`fewerThanThreeExamples` 0, `missingNotation` 0, `missingFurigana` 0, `missingVietnamese` 0), 1.209 câu chọn đáp án hiệu lực (`fewerThanThreeChoice` 152 → 0, `choiceShortfall` 342 → 0), 1.209 câu sắp xếp hiệu lực (`fewerThanThreeOrdering` 0, `orderingShortfall` 0). Đánh dấu `[x]` mục 42; giữ nguyên `[ ]` mục 19 (chưa xác minh phát audio trên thiết bị thật).
- Bằng chứng (2026-11-29): chạy chỉ đọc `tools/report-grammar-highlight.mjs` và `tools/report-content-gaps.mjs` cùng kiểm tra từng mẫu qua `getGrammar` (`src/app/(study)/grammar/repository.ts:138-181`) trên bản sao chỉ đọc DB production (`37f69eb026ba88547b0c522a13dfb39d02279cb7d401125e745203d86e5a7a24`) và supplement hiện hành (`d160b51ffeeabfaa27715a5a4a698e2faf52633cdc9cedba9bb510a566720c6d`): 403/403 mẫu N5–N2 (N5 81, N4 98, N3 101, N2 123) có đúng 3 ví dụ/mẫu (1.209 ví dụ = 1.136 cũ + 73 supplement); vùng tô màu hợp lệ 1.209/1.209 (`current.ALL.highlighted=1209`, `oldHighlighted=1136/1136`, `supplementHighlighted=73/73`, `fixedSupplementAudit=49/49`, `unhighlighted=0`, `mismatch=0`); furigana hợp lệ 1.209/1.209 (`missingNotation=0`, `missingFurigana=0`); bản dịch tiếng Việt 1.209/1.209 (`missingVietnamese=0`); bản tiếng Anh 1.209/1.209 (0 thiếu); 403/403 mẫu đạt ≥2 (và đủ 3/3) ví dụ hoàn chỉnh, 0 mẫu thiếu. Audio TTS tiếng Nhật xác minh qua code (`src/app/(study)/grammar/[id]/page.tsx:206-235` render vô điều kiện `<Speak text={example.japanese} />` ở dòng 233 cho từng câu ví dụ; `src/app/(study)/grammar/speak.tsx:4-49` chọn giọng `/^ja(?:-|$)/i`, phát `ja-JP` tốc độ `0.85`, không tự phát, có trạng thái `disabled` + `role="status"` khi thiếu giọng Nhật) và test (`src/app/(study)/grammar/grammar.test.ts`, `tests/grammar-highlight.test.ts`, `tests/grammar-supplement.test.ts`, `src/app/(study)/grammar/browser-check.ts`). Phát audio trên điện thoại thật không thuộc xác minh này và được chuyển sang checklist thiết bị. Đánh dấu `[x]` mục 19 (`grammar:19`).

Cloze và sắp xếp dùng ví dụ thật/fixture, không bịa câu khi nguồn thiếu. Câu clip chỉ hiện khi đã có liên kết; chưa chứng minh đủ403 mẫu,3bài/mẫu hoặc đủ audio/bản dịch cho mọi ví dụ. Các mục ghép thiếu thành phần vẫn để trống.
