# Clarifications log

Questions the agent asked the owner, the owner's answers, and how each answer was
interpreted. The owner's answers are kept verbatim (Persian) so intent can always be
re-checked. Resulting decisions are copied into `PROJECT.md` §5.

---

## Round 1 — 2026-11-07

### Questions asked (English summary of the agent's proposals)

| # | Topic | Agent's proposal (default) |
|---|-------|----------------------------|
| 1 | Upload method | Resumable multipart upload; browser sends parts directly to MinIO using presigned URLs created by Django; Django only tracks state. Requires MinIO (or a proxy) reachable from the browser. |
| 2 | Concurrency limit scope | Global (whole system), value in `.env`. |
| 3 | Abandoned uploads | After 30 min without activity the upload becomes `paused` and frees its slot; user resumes by re-selecting the same file; unfinished uploads are deleted after 7 days. Both values in `.env`. |
| 4 | Max file size / file types | Asked for an approximate maximum and any type restriction. |
| 5 | Edits after upload | Priority and tags editable, no delete for now; tags are free text; empty name → original file name. |
| 6 | Number of readers | Assume several; `new_file` locks the file it hands out. |
| 7 | Reader APIs | `new_file`, `progress`, `done`/`failed`; requeue if the reader is silent for N minutes. |
| 8 | Reader "output" | A number (e.g. extracted records) plus a free JSON field. |
| 9 | Reader auth | Static API key in `.env`, header `X-API-Key`. |
| 10 | Users | No sign-up page; first admin from `.env`, others via Django admin. Asked whether everyone sees all uploads. |
| 11 | Storage stats | Summary cards on top of the Upload History page. |
| 12 | Elastic page | Table with search, date filter, pagination and a chart; sample/real switch in `.env`. |
| 13 | UI language | Persian RTL with Jalali dates, Ant Design. |
| 14 | Local installs | Asked who installs Node and PostgreSQL on the weak machine. |
| 15 | Internet access | Registry/mirror URLs configurable in `.env`. |
| 16 | Running tests | `docker compose up` runs only the system; tests run via `docker compose -f docker-compose.test.yml up`; results in `test_results/`. |
| 17 | Agent file | `agent_docs/AGENTS.md` plus small root pointer files (`CLAUDE.md`, `AGENTS.md`) as an approved exception. |
| 18 | Docs language | English. |
| 19 | Phases | 0 docs/config → 1 backend core + upload → 2 reader APIs → 3 elastic + stats → 4 React UI. |
| — | Versions | Python 3.12 (Docker), Django 5.2 LTS + DRF + simplejwt, PostgreSQL 17, React + Vite + TypeScript. |

### Owner's answer (verbatim)

> با همه پیشنهادادت موافق هستم به غیر از موارد زیر:
> محدودیت حجم فایل های ورودی نداریم. ممکنه یک ترابایت هم باشد. موردی که باید بررسی شود این است که آیا minio فضای کافی برای ذخیره سازی این فایل را دارد یا نه؟
> یک reader بیشتر نخواهیم داشت.
> نیازی به گزارش n دقیقه ای reader نیست. reader یک api دارد که status فایل در حال خوانش رو به من میده. من باید این api رو هر n دقیقه صدا کنم تا ببینم وضعیت فایلی که آدرسش رو به reader دادم چی هست. در صورت اتمام کار خوانش، وضعیت فایل در pg اتمام خوانش قرار بگیرید. در صورتی که فایلی در وضعیت در حال خوانش بود نباید api new_file آدرس فایل جدید را برگرداند. یک ارور مناسب با این موضوع با کد مناسب برگرداند که reader بفهمد فایل در حال خوانش دارد و نباید فایل جدید بگیرد. حالا اگر status فایلی که در pg در حال خواندن بود در خروجی api statuse سرویس Reader نبود ؛ فایل از حالت در حال خوانش خارج میشود و دوباره به لیست بر میگردد.
> قابلیت تغییر فایل در حال خوانش نیاز نیست. فایلی که در حال خوانش قرار گرفته تا زمانی که reader تمامش کنه یا دیگه status اش رو نده به خوانش ادامه میده. تغییر اولیت فقط زمانی انجام پذیر است که فایل به reader داده نشده است.
> status api قرار نیست بگه چقدر از فایل خوانده شده (فعلا به دلیل زمانبر بودن بدست آوردن تعداد داده ها این امر انجام نمیشود) فقط میگه چند خط را خوندم و چند خط قابل قبول بوده.
> ارتباط با reader با api key ثابتی که بین agent و reader تعریف کردم انجام بشه. باهات موافقم
> همه ادمین هستند و همه آپلود هارو میبینند.
> پیشنهاد: چند کارت خلاصه بالای صفحه تاریخچه.
> در رابطه با داده هایی که از elastic میاد فعلا اطلاعی ندارم و در صفحه مربوط یک جدول با چهار تا ستون میخوام که به صورت sample پر شود.
> زبان رابط کاربری کامل english باشد و هیچ متن فارسی وجود نداشته باشد.
> pg ورژن 16 بریز

### Interpretation

| # | Result |
|---|--------|
| 1 | **Accepted** as proposed (direct browser → MinIO presigned multipart). |
| 2 | **Accepted**: global limit, `MAX_CONCURRENT_UPLOADS=3`. |
| 3 | **Accepted**: 30 min stall → `paused`; 7 days → expired and aborted. |
| 4 | **Changed**: no size limit (files may be ~1 TB or more), no type limit. Before an upload starts (and before it resumes) the backend must check that MinIO has enough free space for it. |
| 5 | **Changed**: a file in `reading` cannot be changed. Priority (and the other metadata) can be changed only while the file has not been handed to the reader. No delete. Free-text tags and the default name were accepted. |
| 6 | **Changed**: exactly one reader. |
| 7 | **Changed**: the reader does not report to us. The reader exposes a *status API*; the uploader polls it every N minutes. Read finished → file becomes "read done" in PostgreSQL. While a file is `reading`, `new_file` must return an error with a suitable HTTP code (not a new file). If the `reading` file is missing from the reader's status output, the file leaves `reading` and goes back to the queue. |
| 8 | **Changed**: the status API reports only *lines read* and *lines accepted* (no percentage). |
| 9 | **Accepted**: one static API key shared between the uploader and the reader. |
| 10 | **Accepted** (no sign-up, admin from `.env`) + everyone is admin and everyone sees all uploads. |
| 11 | **Accepted**: summary cards on top of the Upload History page. |
| 12 | **Changed**: data shape unknown; the Elastic page is a simple table with 4 columns filled with sample data. |
| 13 | **Changed**: UI fully in English, no Persian text at all (so LTR and Gregorian dates). Ant Design kept. |
| 14 | No answer (winget is not available on this machine) → asked again in round 2. |
| 15–19 | **Accepted** as proposed. |
| — | **Changed**: PostgreSQL **16** (not 17). Other versions accepted. |

Follow-up questions raised by these answers: see round 2.

---

## Round 2 — 2026-11-07

### Questions asked (English summary of the agent's proposals)

| # | Topic | Agent's proposal (default) |
|---|-------|----------------------------|
| OQ-1 | Priority direction | 10 = highest (read first), 0 = lowest. |
| OQ-2 | Tie-break "uploaded earlier" | Upload completion time. |
| OQ-3 | Reader status API format | `{"files":[{"file_id","state":"reading"\|"done","lines_read","lines_accepted"}]}`, file identified by our `file_id`. |
| OQ-4 | "Finished" signal | `state: "done"`; reader keeps a finished file in its output until it gets its next file; `new_file` checks the status API immediately when a file is `reading`. |
| OQ-5 | Status API unreachable/error | Change nothing, log + warn; requeue only on a successful response without the file. |
| OQ-6 | Reader failure state | If it exists: `read_failed`, no automatic requeue. |
| OQ-7 | Local PostgreSQL 16 + Node 22 | Owner installs, or agent downloads official portable zips and runs PostgreSQL as a user process (no Windows service). |

### Owner's answer (verbatim)

> خطا در خوانش نداریم. وضعیت state ای reading هست یا done .
> نیازمندی هارو نصب کن. اگر بین دو راه برای نصب برات سوال پیش آمد راهی را انتخاب کن که منابع کمتری مصرف بشه

### Interpretation

| # | Result |
|---|--------|
| OQ-6 | **Answered**: there is no read failure. The reader's `state` is only `reading` or `done`. No `read_failed` state. |
| OQ-3 | **Partly answered**: `state` values `reading` / `done` confirmed. Format and file identifier still open. |
| OQ-7 | **Answered**: the agent installs the requirements; whenever there are two ways, pick the one that uses fewer resources → official portable zips, PostgreSQL runs as a normal user process started only when needed (no Windows service, no auto-start). |
| OQ-1, OQ-2, OQ-4, OQ-5 | **Not answered yet** — asked again. They only affect Phase 2 (queue order and reader polling), not Phase 1. |

---

## Round 3 — 2026-11-07

### Questions asked again (numbered 1–5 in the agent's message)

1. Is 10 the highest priority? 2. Tie-break by upload completion or start time?
3. Status output identifies the file by `file_id` or by MinIO path? 4. Does the reader keep a
finished file in its status output (`state: "done"`) until it gets the next one? 5. If the status
API is unreachable or errors, leave the file unchanged and only show a warning?

### Owner's answer (verbatim)

> 10 بالاترین اولویت.
> file_id
> reader تا 30 روز آینده status فایل خوانده شده رو done بر میگرداند.
> بله

### Interpretation

| # | Result |
|---|--------|
| 1 (OQ-1) | **Answered**: 10 = highest priority (read first), 0 = lowest. |
| 3 (OQ-3) | **Answered**: the status output identifies files by the `file_id` we hand out. Proposed format kept. |
| 4 (OQ-4) | **Answered**: the reader keeps returning `done` for a finished file for 30 days, so a finished file cannot look "missing" between two polls. |
| 5 (OQ-5) | **Answered (yes)**: status API unreachable/error → no state change, log + warning; requeue only when a successful response lacks the file. |
| 2 (OQ-2) | **Not answered** — the four lines map to questions 1, 3, 4, 5. Asked again. |
| OQ-4b | The proposal "when the reader calls `new_file` while a file is `reading`, check the status API right away" was not answered — asked again. |

(Round 4 follows below; rounds 5+ are at the end of the file.)

The owner did not reply to "start Phase 1?" directly; the answers unblock Phase 2 and Phase 1
had no open questions, so Phase 1 was started (approved phase plan, round 1, item 19).

---

## Round 4 — 2026-11-07

### Questions asked

1. (OQ-2) Tie-break "uploaded earlier": upload completion time (proposed) or upload start time?
2. (OQ-4b) When the reader calls `new_file` while a file is `reading`, check the reader status API
   right away (proposed)?
3. (OQ-9) HTTPS or plain HTTP inside the internal network?
- (OQ-8, in the next-step box) Is the `pgsty/minio` image OK?

### Owner's answer (verbatim)

> test_results.zip خروجی های من آمادست.
> سوالات باز:
>
> 1. زمان شروع آپلود
> 2. بله موافقم
> 3. http چون داخل شبکه استفاده میشود.

### Interpretation

| # | Result |
|---|--------|
| OQ-2 | **Answered — differs from the proposal**: equal priority → the upload that **started** earlier (`created_at`) is read first. |
| OQ-4b | **Answered (yes)**: `new_file` checks the reader status API immediately when a file is `reading`. |
| OQ-9 | **Answered**: plain **HTTP**, internal network only. No TLS, no secure-cookie/HSTS settings. |
| OQ-8 | **Not answered explicitly.** The owner ran the test stack with the default `pgsty/minio` image and all MinIO tests passed. Kept as default; asked again. |
| Test run | Strong-machine results received as `test_results.zip` (project root). Reviewed in `testing.md`. |

---

## Round 5 — 2026-11-08 — new request: Swagger

### Owner's request (verbatim)

> حالا swagger هم نیاز دارم.

### Interpretation

New need, consistent with the existing rules (no conflict, R3). Not asked back because the defaults
were clear and reversible; chosen defaults (owner can change them): Swagger UI at `/api/docs/`,
schema at `/api/schema/`, docs pages public inside the internal network, switch
`API_DOCS_ENABLED`, assets served locally. Recorded as D41.
