# Bible Study PDF Preview — Frontend Handover

## Latest implementation and revalidation — 2026-12-16

> This is the current status and supersedes the earlier addendum and original handover wherever they conflict. The earlier reports are retained below as historical records. Application changes remain local and uncommitted. The explicitly authorized production migrations were applied; no production records or Media Vault assets were changed.

### Repository, migrations and deployment

- **VERIFIED** — Backend repository `SmashRex/asf-digital-platform-backend`, branch `fix/restore-website-copy-defaults`, HEAD `4e7786adb45d69025eb3f0839d1f1178ef6e3758`. Implementation and handover edits are uncommitted and unpushed.
- **VERIFIED** — Recent backend history includes `52d5049` (Bible Study work), `86cc8ad` (Bible Study route changes), and HEAD `4e7786a` (member-name handling).
- **VERIFIED** — Frontend is the separate worktree `asf-frontend`, same branch, HEAD `0b3343d290adffdec7b84c5d8b6a1d86791e0d64`. It contains pre-existing unrelated member-name changes as well as this task’s Bible Study changes; unrelated files were left untouched.
- **VERIFIED** — Production Neon started at migration 0046. `npm run db:migrate` applied 0047 (nullable `users.first_name` and `users.last_name`) and 0048 (seed empty `public.bible-study.theme` placement). A subsequent read-only check confirmed ledger 0048, both columns, and `current_asset_id = null`. No assets or user records were modified.
- **VERIFIED** — Backend tests used `.env.test`, whose database host differs from production. The isolated test database was migrated separately. Tests never used the production database.
- **UNVERIFIED** — Render deployment of these code changes. No commit, push or deployment was made. The production database schema being migrated does not mean the production API is running this code.
- **UNVERIFIED** — Authenticated deployed API workflows and production login after migration; no production login or API mutation was attempted.

### Current implementation status and evidence

| Area | Status | Current evidence |
|---|---|---|
| PDF validation and size handling | **VERIFIED** | Controller checks MIME/extension, signature, empty file, extractable pages and 50-page maximum. Multer’s 10 MB limit now returns 413 / `PAYLOAD_TOO_LARGE`. Fake PDF, missing file and oversized PDF tests pass. No OCR is performed. |
| Extraction counts, order and page provenance | **VERIFIED (fixtures only)** | Generic lesson “Introduction” no longer creates a false introductory study. Five-study fixture returns five; the 26-page fixture returns 12 ordered studies and expected foreword/preface/intro page ranges. No claim is made about arbitrary PDFs or the user’s unprovided PDF. |
| Nested guide, references, prayers and persistence of lesson fields | **VERIFIED (fixtures/lifecycle)** | Parser/API tests cover extracted fields; acceptance lifecycle verifies nested guide, prayer points, page provenance and draft lessons persist. |
| `POST /api/bible-study/upload-outline` persistence | **VERIFIED** | The endpoint saves a `pending_review` import in Neon and returns `importId`. `previewOnly: true` and `uploadToNeon: false` mean no final series/lessons yet; they do not mean no database write. |
| Original PDF archival | **IMPLEMENTED, NOT RETESTED against Cloudinary** | Production-configured upload is implemented. Test mode disables Cloudinary and returns `cloudinarySave: false`; no live upload/download was made. Archive failure warns and prevents acceptance until an archive exists. |
| Import list/detail/edit/reject/accept | **VERIFIED (isolated integration DB)** | Lifecycle tests cover all operations, review authorization, transactional acceptance, retry idempotency, draft status and archive requirement. A duplicate pending import can now attach recovered archive metadata on retry; a regression test verifies this. Archive metadata in tests is a fixture. |
| Acceptance rollback, expiry and referenced-asset protection | **VERIFIED (isolated integration DB)** | Rollback now reaches a missing-session DB error and leaves no orphan series/asset. Expiry/reference tests pass. Import archive public IDs now block media-asset deletion. Cleanup only targeted test-created records. |
| Series list/detail/create and archive/restore | **VERIFIED (isolated integration DB)** | Series tests cover creation, read visibility, Tuesday/date generation and draft/publication state. One Tuesday-only case was skipped because the run date was not Tuesday. |
| `PATCH /api/bible-study/series/:id` | **VERIFIED (isolated integration DB)** | Added title, theme and academic-session edits, including clearing session, validation, missing-series and member-denial cases. Frontend series detail now has an edit form. |
| Theme placement GET/PUT/DELETE | **VERIFIED (isolated integration DB; media provider mocked)** | Added DELETE assignment removal (does not delete asset). Tests verify empty slot, upload, assignment, replacement, denial, unassignment, asset survival and blocking deletion while assigned. Production slot is seeded but intentionally unassigned until Publicity selects an uploaded image. |
| Media Vault frontend integration | **IMPLEMENTED, TYPECHECKED** | Corrected asset list/upload/delete paths and added theme assignment/unassignment UI. No browser-level test or live Cloudinary upload was performed. Publicity Coordinator office policy remains the write guard. |
| Publicity vs Bible Study Coordinator authorization | **VERIFIED (isolated integration DB)** | Route-level capability/office tests pass. Mutating routes require `publicity-coordinator`; capability flags alone do not bypass that office policy. |
| Original PDF retrieval | **PARTIALLY VERIFIED** | Lifecycle test verifies fixture URL metadata, filename, MIME and provenance. Live Cloudinary retrieval was not tested. |
| Frontmatter scripture-reference fields | **VERIFIED in frontend fixture test** | Types and preview UI support foreword, preface and introductory-study references, tolerate older payloads that omit them, and render all three in the import flow test. |
| Structured first/last-name database columns | **VERIFIED in production schema** | Migration 0047 is applied and both columns confirmed. Login/API behavior after deployment is not verified. |

### Test results and readiness

- **Passed:** backend `npm run build`.
- **Passed:** backend `npm test -- tests/bibleStudy.test.ts tests/bibleStudyImportLifecycle.test.ts tests/bibleStudySeries.test.ts tests/bibleStudyThemeMedia.test.ts tests/publicityAccess.test.ts` — final run: 5 files, 39 passed, 1 skipped, 40 total, including the duplicate-import archive association regression test; dedicated `.env.test` DB; media provider mocked.
- **Passed separately after the archive-retry fix:** `npm test -- tests/bibleStudyImportLifecycle.test.ts` — 1 file, 5 passed.
- **Passed:** frontend `npm run lint` (`tsc --noEmit`).
- **Passed:** frontend Bible Study service + import-flow tests — 2 files, 33 passed; import-flow rerun with frontmatter-reference assertions — 6 passed.
- **Passed:** production migration command, followed by read-only verification of migration 0048, name columns, and unassigned placement.
- **Not tested:** user’s PDF, live Cloudinary, production login, authenticated Render endpoints, deployed browser flows, and full test suites.
- **Google AI Studio:** **READY FOR FRONTEND CONTRACT INTEGRATION**, but **NOT READY FOR production sign-off** until code changes are reviewed/committed/deployed and authenticated API plus Cloudinary behavior are tested in the intended environment.

## Historical revalidation baseline — pre-implementation, 2026-12-16

> The following status, endpoint table, test results and deployment statements record the earlier pre-fix verification only. They are retained for history and are superseded by “Latest implementation and revalidation” above; do not treat them as current.

### Repository and deployment state

- **VERIFIED** — Repository: `SmashRex/asf-digital-platform-backend`; branch: `fix/restore-website-copy-defaults`; HEAD: `4e7786adb45d69025eb3f0839d1f1178ef6e3758`.
- **VERIFIED** — At the start of this revalidation the backend worktree was clean. HEAD matched `origin/fix/restore-website-copy-defaults`; therefore the code commit was committed and pushed before this documentation update.
- **VERIFIED** — Relevant history includes `52d5049` (Bible Study work), `86cc8ad` (Bible Study route/honorific changes), and HEAD `4e7786a` (member name-field consolidation). This verifies code changed after the earlier handover baseline.
- **UNVERIFIED** — Whether the currently running Render application contains HEAD `4e7786a`. Render `/health` and `/ready` returned healthy, but those responses do not identify a deployed commit.
- **PARTIALLY VERIFIED** — The deployed API was checked only through public health/readiness and `GET /api/media/placements/public.bible-study.theme` (404). Authenticated Bible Study APIs were not called on Render.
- **VERIFIED** — Production Neon was inspected read-only. Its migration ledger contains 0044–0046; relevant Bible Study schema objects and `source_page_range`/`nested_study_guide` exist. Production `users` has `name` and does not have `first_name`/`last_name`; current backend schema/code no longer selects those legacy columns.
- **VERIFIED** — A separate `.env.test` Neon host was used for integration tests; it is not the production host. Test database migration history includes 0047. No migration was run against either database.
- **PARTIALLY VERIFIED** — `npx drizzle-kit check` passed. SQL migrations are present through 0047, while checked-in Drizzle snapshots stop at 0043; future schema-generation parity was not tested. A passing journal check is not proof of production schema equivalence.

### Current findings and endpoint status

| Claim / endpoint | Status | Revalidation evidence and correction |
|---|---|---|
| PDF upload validation | **PARTIALLY VERIFIED** | `src/modules/bible-study/bibleStudy.controller.ts` and `bibleStudy.routes.ts` enforce one PDF, `.pdf` filename, MIME, PDF signature, text extraction, a 10 MB upload limit and a 50-page limit. Fake-PDF and missing-file cases passed in `tests/bibleStudy.test.ts`; no over-size or over-page test was run. Multer errors, including the 10 MB limit, are mapped by `handleUpload` to HTTP 400 / `INVALID_FILE`, not the 413/`PAYLOAD_TOO_LARGE` contract some clients may expect. No OCR is performed. |
| Page-aware extraction and section order | **PARTIALLY VERIFIED** | `src/utils/pdfOutlineExtractor.ts` retains page text, section order and page ranges. The 26-page fixture API test passed with 12 studies and expected foreword, preface and introductory-study page ranges. This verifies that fixture and its expected structure, not accuracy for arbitrary PDFs. |
| Existing 5-study sample fixture | **FAILED** | `tests/bibleStudy.test.ts` still expects 5 studies, but current `POST /api/bible-study/upload-outline` returned 6. Assertions after the count were not reached. Resolve whether the extra detected block is valid or a false positive, then update implementation or fixture expectation; do not treat the old count as verified. |
| Nested study-guide extraction | **IMPLEMENTED, NOT RETESTED** | The parser builds nested items and the import/lesson schemas support them. The 26-page test does not assert the extracted nested tree, and the actual user PDF was not supplied here. |
| Scripture references and prayer points | **PARTIALLY VERIFIED** | Parser/API fixture assertions cover extracted reference data and prayer-point fields; accepted-lesson lifecycle tests cover storing those fields. This is fixture evidence only. Backend front-matter sections also contain `scriptureReferences`. |
| `POST /api/bible-study/upload-outline` persistence | **VERIFIED** | The route calls `createImport` and stores a `pending_review` import in Neon. `persistence.previewOnly: true` and `uploadToNeon: false` mean no final series/lesson rows are created yet; they do **not** mean the request is database-write-free. The same response declares `importRecordSaved: true` and returns `importId`. The existing test title “without persistence” is misleading: its assertion confirms `importRecordSaved: true`. |
| Original PDF archival to Cloudinary | **IMPLEMENTED, NOT RETESTED** | Upload/archive logic is present in `bibleStudy.controller.ts`; the configured production provider was deliberately not invoked. `.env.test` has no Cloudinary setup. Archive errors are caught and returned as warnings while the import can still be saved; consequently an HTTP success does not prove an archive exists. Acceptance then requires the archive. The upload controller does not return the frontend-mapped `MEDIA_UPLOAD_FAILED` error for this path. |
| `GET /imports`, `GET /imports/:id`, `PUT /imports/:id`, reject | **VERIFIED** | `tests/bibleStudyImportLifecycle.test.ts` passed “supports listing, retrieving, reviewing, rejecting, validation and authorization.” These routes are present in `src/modules/bible-study/bibleStudy.routes.ts`; only pending-review imports are editable/rejectable. |
| `POST /imports/:id/accept`: normal creation, draft status and retry idempotency | **VERIFIED** | The lifecycle test “accepts atomically, is idempotent under retry, and preserves lesson/document data through restore” passed; series tests also confirmed accepted/created lessons remain drafts until published. The test archive URL is a fixture, not a live Cloudinary object. |
| Acceptance rollback on database failure | **PARTIALLY VERIFIED** | `tests/bibleStudyImportLifecycle.test.ts` intended to force a missing-session database failure, but its request omitted the required series/lesson theme. Validation returned 400 before the transaction; the expected 500/rollback path was not exercised. Transactional code exists, but this failure scenario is not verified. |
| Import expiry and archive-reference protection | **VERIFIED** | The lifecycle expiry test passed for eligible/accepted/referenced records. `src/modules/bible-study/bibleStudyImportCleanup.service.ts` checks media-asset and other-import references before deleting an expired Cloudinary object, and the scheduled job runs daily at 03:15 Africa/Lagos. Default retention is 7 days. No production cleanup was run. |
| `GET/POST /series`, `GET /series/:id` | **PARTIALLY VERIFIED** | Series integration tests exercised creation, validation, member visibility and draft/publication behavior; 1 series test failed because it expected a pre-existing standalone study absent from the isolated test database. |
| `PATCH /api/bible-study/series/:id` for title/theme/session editing | **NOT IMPLEMENTED** | No general series-update route or service exists. Only `PATCH /series/:id/archive` and `/restore` are implemented. The frontend cannot edit a series title, theme or academic session after creation through this API. |
| Theme placement `GET /api/media/placements/public.bible-study.theme` | **PARTIALLY VERIFIED** | Route exists, but production returned 404 because that placement row is absent. No placement was created or changed. |
| Theme placement `PUT` / placement `DELETE` | **PARTIALLY VERIFIED** / **NOT IMPLEMENTED** | `PUT /api/media/placements/:key` exists and is protected by the Publicity Coordinator office, but assignment/replacement was not retested. No `DELETE /api/media/placements/:key` route exists. `DELETE /api/media/assets/:id` is a different operation and may delete an unreferenced underlying asset; it is not placement removal. No asset or placement mutation was attempted. |
| Protection against deleting referenced Media Vault assets | **IMPLEMENTED, NOT RETESTED** | `src/modules/media/media.service.ts` checks asset references before asset deletion. Import cleanup separately retains referenced assets. No asset-delete request was made, preserving the user's no-deletion requirement. |
| Authorization: Publicity Coordinator vs. capability scopes | **PARTIALLY VERIFIED** | Upload/import/series write and Media Vault management routes use `requireOffice("publicity-coordinator")`, not `media:manage` or `bible_study:manage`. The passing import lifecycle test confirms a Publicity Coordinator path and ordinary-member denial. By code, a Publicity Coordinator is admitted irrespective of those capability flags, while a Bible Study Coordinator with only `bible_study:manage` does not satisfy this office guard. The requested capability/role combinations were not separately exercised with live test accounts. |
| Original-PDF retrieval | **PARTIALLY VERIFIED** | Lifecycle test retrieved expected filename, MIME type and page provenance for a fixture archive. The route returns a URL rather than proxying bytes. A real Cloudinary upload and download were not tested. |
| Frontmatter contract in frontend | **PARTIALLY VERIFIED** | Backend `FrontMatterSection` includes `scriptureReferences`; frontend `src/types/bibleStudy.ts` omits it. `DocumentPreviewPanel.tsx` also does not render those references for foreword/preface or the introductory-study card. These values can be extracted yet remain unavailable to the frontend review UI. Backend intro is also represented as study 1; the UI presents the intro metadata card as well as the editable lesson list, so confirm whether that two-place presentation is intended. |
| Frontend import workflow | **VERIFIED (mocked/unit scope)** | Frontend import-flow and Bible Study service tests passed (33/33). These tests do not call the deployed backend and do not verify Cloudinary or production data. Frontend supports upload, persistent import review, save, reject, accept, nested-study fields, provenance and archive URL handling. |

### Previous handover statements that remain correct

- **VERIFIED** — The listed upload, import lifecycle, series create/read, lesson, publish/unpublish/archive and original-PDF retrieval routes exist, subject to the route limitations above.
- **VERIFIED** — Upload is a review/preview stage for final Bible Study content, while still creating a persistent import record.
- **VERIFIED** — First acceptance associates the archived PDF, creates the series and lessons transactionally in code; accepted lessons remain drafts, and retries are idempotent in the passing lifecycle test.
- **VERIFIED** — Accepted lesson data supports `nestedStudyGuide`, `scriptureReferences`, `prayerPoints` and `sourcePageRange`; original-PDF retrieval returns a stored URL and provenance metadata.
- **VERIFIED** — Series start dates are validated as Tuesdays and lesson dates are generated weekly.

### Previous handover statements that are outdated, incomplete or incorrect

- The phrase “preview without persistence” is inaccurate if it implies no Neon write. A pending-review import row is persisted; only final series/lesson creation waits for acceptance.
- The prior acceptance rollback test did not reach the transaction because its payload failed theme validation. Rollback under an actual database failure remains unverified.
- The sample PDF’s former expected count of five is not the current route result; it returned six. Do not rely on that assertion until the discrepancy is resolved.
- Frontend type definitions omit backend front-matter scripture-reference fields, and the review UI does not render them.
- An upload archive failure is a warning/absent archive, not the documented `MEDIA_UPLOAD_FAILED` response from this controller.
- There is no series edit `PATCH /series/:id` and no placement-removal `DELETE /placements/:key`.
- The placement `public.bible-study.theme` is not present in production, despite the endpoint being implemented.
- Acceptance’s per-lesson theme may be omitted when a series theme is supplied (or every lesson must supply a theme); the older interface presents lesson theme as always required.
- Production schema was rechecked read-only and has migrations 0044–0046. Migration 0047 appears only in the separate test database in this verification.

### Tests actually executed

- **Passed:** `npm test -- tests/pdfOutlineExtractor.test.ts tests/bibleStudy.validation.test.ts` — 2 files, 8 tests passed.
- **Passed:** `npx drizzle-kit check`.
- **Passed:** frontend `npm test -- src/components/admin/__tests__/BibleStudyImportFlow.test.tsx src/services/bibleStudy/__tests__/bibleStudy.service.test.ts` — 2 files, 33 tests passed.
- **Mixed:** `npm test -- tests/bibleStudy.test.ts tests/bibleStudyImportLifecycle.test.ts tests/bibleStudySeries.test.ts tests/publicityAccess.test.ts` — 4 files; 22 passed, 11 failed, 1 skipped (34 total). The principal failures were the 5-versus-6 extraction expectation; a rollback test rejected with 400 before reaching the transaction; a standalone-study expectation against an empty isolated fixture; and `publicityAccess.test.ts` setup registration returned 400, causing dependent missing-cookie failures. Authorization claims from that suite are not treated as verified.
- The `tests/bibleStudyThemeMedia.test.ts` suite was not run: it mutates a placement and invokes Cloudinary, while the test environment has no isolated Cloudinary configuration. No production assets or placements were touched.
- **Not tested:** the user’s actual PDF (not provided, as instructed); live Cloudinary archival/retrieval; authenticated deployed API workflows; production mutation endpoints; series update; placement assignment/removal; the transactional rollback failure path.

### Deployment and frontend readiness

- **Implemented locally:** current source at HEAD above.
- **Committed and pushed:** source HEAD `4e7786a` matched the tracked remote before this documentation-only edit.
- **Documentation:** this revalidation is an uncommitted update to this file; it has not been pushed.
- **Deployed on Render / deployed commit:** **UNVERIFIED**. Health and readiness passed, but no deployed build identifier was returned and no deployment was triggered.
- **Production Neon:** schema/migration state **VERIFIED read-only**; no production writes/migrations were made.
- **Google AI Studio integration readiness:** **NOT READY for final integration sign-off.** Priorities: resolve the 5-vs-6 fixture result; decide/add series editing; provision the theme placement and specify safe unassignment (without deleting assets); clarify role vs capability policy and test the requested combinations; correct frontend frontmatter scripture-reference types/rendering; exercise Cloudinary on an isolated provider; and repair/replace the stale rollback and authorization test setup before relying on those assertions.

---

## Original handover baseline (retained)

## Preview endpoint

```text
POST /api/bible-study/upload-outline
Content-Type: multipart/form-data
Cookie: asf_session=<session-token>
```

- Authentication: existing ASF session cookie; use `credentials: "include"`.
- Authorization: `publicity-coordinator` office.
- Multipart field: `file`.
- Limits: exactly one PDF, filename ends in `.pdf`, MIME `application/pdf`, 10 MB maximum, 50 pages maximum.
- Optional query: `?includeRawText=true`.
- Do not set `Content-Type` manually; the browser must set the multipart boundary.

## Success response

```ts
interface ApiSuccess<T> {
  success: true;
  data: T;
  message: string;
  meta?: { total?: number; page?: number; limit?: number };
}

interface PageProvenance {
  startPage: number;
  endPage: number;
}

interface FrontMatterSection {
  type: "foreword" | "preface";
  title: string;
  text: string;
  pageRange: PageProvenance;
  signatory: string | null;
  signatoryTitle: string | null;
}

interface IntroductoryStudy {
  sectionType: "introductory-study";
  title: string;
  theme: string | null;
  textReferences: string[];
  introduction: string | null;
  conclusion: string | null;
  memoryVerseRef: string | null;
  memoryVerseText: string | null;
  otherFields: Record<string, string>;
  pageRange: PageProvenance;
  rawText: string;
  warnings: string[];
}

interface NestedListItem {
  marker: string | null;
  text: string;
  level: number;
  children: NestedListItem[];
}

interface ScriptureReference {
  raw: string;
  recognized: boolean;
  bookId: string | null;
  bookName: string | null;
  chapter: number;
  verseStart: number;
  verseEnd: number | null;
  confidenceStatus: "high" | "medium" | "low" | "unrecognised";
  confidence: number;
  translationLabel: string | null;
}

interface ExtractedStudy {
  lessonNumberGuess: number | null;
  startPage: number;
  endPage: number;
  rawBlockText: string;
  extracted: {
    title: string | null;
    lessonNumber: number | null;
    studyHeading: string | null;
    topic: string | null;
    theme: string | null;
    subTheme: string | null;
    textRef: string | null;
    textScriptures: string[];
    memoryVerseRef: string | null;
    memoryVerseText: string | null;
    aim: string | null;
    aims: string[];
    introduction: string | null;
    studyGuide: string[];
    nestedStudyGuide: NestedListItem[];
    discussionQuestions: string[];
    conclusion: string | null;
    prayerPoints: string[];
    foodForThought: string | null;
    scriptureReferences: ScriptureReference[];
  };
}

interface BibleStudyImport {
  id: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  pageCount: number;
  extractedPayload: Omit<DocumentPreviewResponse, "importId">;
  reviewedPayload: Record<string, unknown> | null;
  archiveProvider: string | null;
  archivePublicId: string | null;
  archiveUrl: string | null;
  archiveFormat: string | null;
  archiveBytes: number | null;
  status: "processing" | "pending_review" | "accepted" | "rejected" | "expired";
  createdBy: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  acceptedSeriesId: string | null;
  rejectionReason: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface OutlineArchiveReference {
  provider: "cloudinary";
  publicId: string;
  secureUrl: string;
  resourceType: "raw";
  format: string;
  sizeBytes: number;
  sha256: string;
  originalFilename: string;
}

interface DocumentPreviewResponse {
  document: {
    title: string | null;
    documentType: "Bible Study Manual";
    academicSession: string | null;
    originalFilename: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
    pageCount: number;
    foreword: FrontMatterSection | null;
    preface: FrontMatterSection | null;
    contents: string | null;
    introductoryStudy: IntroductoryStudy | null;
    mainThemes: string[];
    subThemes: string[];
    signatories: Array<{ name: string; title: string | null }>;
    extractionStatus: "pending-review";
    warnings: string[];
  };
  pagesProcessed: number;
  pages: Array<{ pageNumber: number; empty: boolean }>;
  studiesFound: number;
  studies: ExtractedStudy[];
  sectionOrder: Array<
    | { sectionType: "foreword"; id: "foreword" }
    | { sectionType: "preface"; id: "preface" }
    | { sectionType: "introductory-study"; id: "introductory-study" }
    | { sectionType: "study"; id: string }
  >;
  persistence: {
    previewOnly: true;
    uploadToNeon: false;
    importRecordSaved: true;
    cloudinarySave: boolean;
  };
  importId: string;
  outlineArchive?: OutlineArchiveReference;
  rawText?: string;
}

type UploadPreviewSuccess = ApiSuccess<DocumentPreviewResponse>;
```

## Frontend behaviour

- Render `document.foreword`, `document.preface`, `document.introductoryStudy`, and `studies` dynamically.
- Do not assume 11 studies, 26 pages, fixed section names, fixed ranges, or fixed positions.
- Render every present field and preserve absent fields as `null` or `[]`.
- Render `rawBlockText` and source page ranges as review provenance.
- Recurse through `nestedStudyGuide[].children`.
- Render `document.warnings` and unknown/low-confidence fields for human review.
- Only references with `confidenceStatus: "high"` or `confidenceStatus: "medium"` and `recognized: true` may open the existing Bible popup. Low or unrecognised references remain readable text.
- Preview persists the extraction payload as a pending-review import record in Neon and returns `importId`. It does not create permanent Bible Study series/lesson content or publish anything.
- `persistence.uploadToNeon: false` means no permanent Bible Study content rows were created. `persistence.importRecordSaved: true` explicitly indicates a review-draft row was stored.
- A PDF archive is only claimed when `outlineArchive` is present and `persistence.cloudinarySave` is true.
- Cloudinary configuration is server-side. Never request or receive credentials.

## Bible popup contract

Use the existing member Bible system:

```text
GET /api/bible/translations
GET /api/bible/books
GET /api/bible/:translationId/:bookId/:chapter?verseStart=&verseEnd=
```

Pass the confirmed reference fields to the existing popup component/service:

```ts
interface BiblePopupRequest {
  bookId: string;
  chapter: number;
  verseStart: number;
  verseEnd: number | null;
  translationId: string;
}
```

The member remains in the Bible Study screen. Do not redirect to `/bible`.

## Error response

```ts
interface ApiError {
  success: false;
  error: {
    code: string;
    message: string;
    details: unknown | null;
  };
}
```

| Status | Code | Meaning |
|---|---|---|
| 401 | `NO_SESSION` / `INVALID_SESSION` | No valid session |
| 403 | `OFFICE_REQUIRED` | Publicity coordinator required |
| 400 | `NO_FILE` | File missing |
| 400 | `EMPTY_FILE` | File has zero bytes |
| 400 | `MIME_EXTENSION_MISMATCH` | MIME or `.pdf` filename mismatch |
| 400 | `INVALID_PDF` | Signature or parser failure |
| 400 | `PDF_TEXT_NOT_FOUND` | Empty or scanned text |
| 400 | `PAGE_LIMIT_EXCEEDED` | More than 50 pages |
| 413 | `PAYLOAD_TOO_LARGE` | Request/file size limit |
| 500 | `MEDIA_UPLOAD_FAILED` | Cloudinary archive failure |
| 500 | `INTERNAL_ERROR` | Unexpected failure |

## Acceptance status

The preview route now creates a persistent import/review record with status `pending_review`. Migration `0044_bible_study_import_lifecycle.sql` was applied to the production Neon endpoint loaded from `.env`. Migration `0045_bible_study_lesson_page_provenance.sql` has been tested locally and on the isolated `.env.test` branch only; it is not applied to production. The route does not create Bible Study lessons or publish them. Do not deploy the code requiring `source_page_range` until migration `0045` is approved and applied to the intended deployment database.

### Import lifecycle endpoints

```text
GET    /api/bible-study/imports
GET    /api/bible-study/imports/:id
PUT    /api/bible-study/imports/:id
POST   /api/bible-study/imports/:id/reject
POST   /api/bible-study/imports/:id/accept
PATCH  /api/bible-study/series/:id/archive
PATCH  /api/bible-study/series/:id/restore
```

All import endpoints, plus series creation/archive/restore, require `requireAuth` and the `publicity-coordinator` office. Series list/retrieval routes require authentication; they expose published content to members and unpublished content to coordinators.

List query:

```ts
interface ImportListQuery {
  status?: "processing" | "pending_review" | "accepted" | "rejected" | "expired";
  page?: number;
  limit?: number;
}
```

Review update:

```ts
interface UpdateImportRequest {
  reviewedPayload: Record<string, unknown>;
}
```

Rejection:

```ts
interface RejectImportRequest {
  reason: string;
}
```

Acceptance:

```ts
interface AcceptImportRequest {
  title: string;
  theme?: string;
  startDate: string;
  academicSessionId?: string;
  lessons: Array<{
    lessonNumber: number;
    title?: string;
    topic: string;
    theme: string;
    textRef: string;
    textContent?: string;
    memoryVerseRef: string;
    memoryVerseText: string;
    aim: string;
    aims?: string[];
    introduction: string;
    studyGuide?: string[];
    nestedStudyGuide?: NestedListItem[];
    discussionQuestions?: string[];
    scriptureReferences?: ScriptureReference[];
    conclusion: string;
    prayerPoints?: string[];
    studyHeading?: string | null;
    foodForThought?: string | null;
    sourcePageRange?: PageProvenance | null;
  }>;
}
```

The import ID is the idempotency boundary; repeated acceptance returns its existing series and cannot create a duplicate. Acceptance locks the import row, creates the series, original-PDF media association and all lessons in one database transaction, and records the audit event in that transaction. A database failure rolls back the full operation and leaves the import pending/recoverable. An original-PDF archive is required before acceptance. Accepted lessons remain drafts and use the scheduled Tuesday dates derived from `startDate`.

The accepted import retains the full extracted payload, including foreword, preface, introductory study, page provenance, prayer points, nested study-guide items and scripture references. Each accepted lesson stores its `sourcePageRange`, `outlineAssetId`, `prayerPoints`, `nestedStudyGuide` and `scriptureReferences`. No `prayerText` field exists in the backend schema.

## Complete lifecycle, series, and lesson contracts

All paths below are under `/api/bible-study`. Every route requires a valid `asf_session` cookie. Import list/retrieval and all import mutations require the `publicity-coordinator` office. Series and lesson list/retrieval routes are available to authenticated members; series creation/archive/restore, lesson writes, and publish/unpublish require the coordinator office. Members only see published lesson content; series list visibility is limited to active/completed series with a published lesson. Use `credentials: "include"`.

### Imports

```text
GET    /imports?status=&page=&limit=
GET    /imports/:id
PUT    /imports/:id
POST   /imports/:id/reject
POST   /imports/:id/accept
```

- List response: `ApiSuccess<BibleStudyImport[]>`, with `meta.total`, `meta.page`, and `meta.limit`.
- Retrieve, review, and reject responses: `ApiSuccess<BibleStudyImport>`.
- `PUT` body: `{ reviewedPayload: Record<string, unknown> }`. Only pending-review imports can be edited.
- Reject body: `{ reason: string }`, 3–1000 characters. Only pending-review imports can be rejected.
- Accept returns `ApiSuccess<{ acceptedSeriesId: string; duplicate: true }>` on retry, or `ApiSuccess<{ acceptedSeriesId: string; series: BibleStudySeries; lessons: BibleStudyLesson[]; duplicate: false }>` on first acceptance.

### Series list and lifecycle

```text
POST   /series
GET    /series?page=&limit=
GET    /series/:id
PATCH  /series/:id/archive
PATCH  /series/:id/restore
```

- `POST /series` body is `{ title: string; theme?: string; startDate: string; academicSessionId?: string; lessons: AcceptImportRequest["lessons"] }`. `startDate` must be a Tuesday; lesson numbers must be a unique sequence beginning at 1. Lesson dates are generated weekly from the start date.
- `GET /series` returns `ApiSuccess<BibleStudySeries[]>` with pagination metadata.
- `GET /series/:id` returns `ApiSuccess<{ series: BibleStudySeries; lessons: BibleStudyLesson[] }>`.
- Archive sets only the series status to `Archived`; restore sets it to `Active`. Neither operation changes lesson publication statuses or the original document association.

### Lessons, scheduling, publication, and source PDF

```text
POST   /
GET    /?page=&limit=&status=
GET    /:id
PUT    /:id
PATCH  /:id/publish
PATCH  /:id/unpublish
PATCH  /:id/archive
GET    /:id/original-pdf
```

- Manual lesson creation requires `lessonNumber`, `title`, `topic`, `theme`, `studyDate`, `textRef`, `memoryVerseRef`, `memoryVerseText`, `aim`, `introduction`, and `conclusion`. Arrays default to `[]`; `textContent`, `studyHeading`, `foodForThought`, `outlineAssetId`, and `sourcePageRange` are optional.
- Series/acceptance lesson entries require `lessonNumber`, `topic`, `theme`, `textRef`, `memoryVerseRef`, `memoryVerseText`, `aim`, `introduction`, and `conclusion`. `title` is optional and defaults to `topic`; arrays default to `[]`. `sourcePageRange` is optional or `null`.
- `GET /:id/original-pdf` returns `ApiSuccess<{ url: string; originalFilename: string | null; mimeType: string; sizeBytes: number; format: string; pageProvenance: PageProvenance | null }>` for a published lesson (or any lesson visible to a publicity coordinator). The client opens/downloads the returned Cloudinary URL; the server does not proxy the PDF bytes.
- Publish and unpublish are explicit lesson operations. Series archive/restore does not publish or unpublish lessons.

```ts
interface BibleStudySeries {
  id: string;
  title: string;
  theme: string | null;
  startDate: string;
  status: "Draft" | "Active" | "Completed" | "Archived";
  academicSessionId: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

interface BibleStudyLesson {
  id: string;
  lessonNumber: number;
  title: string;
  studyHeading: string | null;
  topic: string;
  theme: string;
  studyDate: string;
  scheduledDate: string | null;
  textRef: string;
  textContent: string | null;
  scriptureReferences: ScriptureReference[];
  memoryVerseRef: string;
  memoryVerseText: string;
  aim: string;
  aims: string[];
  introduction: string;
  studyGuide: string[];
  discussionQuestions: string[];
  nestedStudyGuide: NestedListItem[];
  conclusion: string;
  prayerPoints: string[];
  foodForThought: string | null;
  sourcePageRange: PageProvenance | null;
  outlineAssetId: string | null;
  publicationStatus: "draft" | "published" | "archived";
  seriesId: string | null;
  createdBy: string | null;
  publishedBy: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface CreateBibleStudyLessonRequest {
  lessonNumber: number;
  title: string;
  studyHeading?: string | null;
  topic: string;
  theme: string;
  studyDate: string;
  textRef: string;
  scriptureReferences?: ScriptureReference[];
  textContent?: string;
  memoryVerseRef: string;
  memoryVerseText: string;
  aim: string;
  aims?: string[];
  introduction: string;
  studyGuide?: string[];
  discussionQuestions?: string[];
  nestedStudyGuide?: NestedListItem[];
  conclusion: string;
  prayerPoints?: string[];
  foodForThought?: string | null;
  outlineAssetId?: string | null;
  sourcePageRange?: PageProvenance | null;
}

type UpdateBibleStudyLessonRequest = Partial<CreateBibleStudyLessonRequest>;
```

Array fields omitted from lesson/series requests default to `[]` on the API. `publicationStatus`, `scheduledDate`, `createdBy`, and timestamps are response-only and cannot be set by lesson creation.

### Lifecycle errors

| HTTP | Codes | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR`, `START_DATE_NOT_TUESDAY`, `INVALID_LESSON_SEQUENCE`, `NO_LESSONS_PROVIDED` | Invalid request or schedule |
| 401 | `NO_SESSION`, `INVALID_SESSION` | Missing/expired session |
| 403 | `OFFICE_REQUIRED` / `PUBLICITY_ACCESS_REQUIRED` | Coordinator-only operation |
| 404 | `IMPORT_NOT_FOUND`, `SERIES_NOT_FOUND`, `STUDY_NOT_FOUND`, `ORIGINAL_PDF_NOT_FOUND` | Record or source file is absent |
| 409 | `IMPORT_NOT_EDITABLE`, `IMPORT_NOT_REJECTABLE`, `IMPORT_NOT_ACCEPTABLE`, `ORIGINAL_PDF_ARCHIVE_REQUIRED`, `ALREADY_PUBLISHED`, `INVALID_STATUS` | Lifecycle conflict |
| 500 | `MEDIA_UPLOAD_FAILED`, `INTERNAL_ERROR` | Storage/provider or unexpected failure |

### Abandoned import retention

Unaccepted imports expire after `BIBLE_STUDY_IMPORT_RETENTION_DAYS` (default 7). The server starts a daily worker at 03:15 Africa/Lagos, with an immediate startup pass. Each import is locked and checked again before cleanup; accepted imports and imports linked to a series are excluded. The worker records one `system_events` row per action, clears extracted/reviewed payloads, and only deletes an original Cloudinary PDF when no media asset or other import references its public ID. Provider deletion treats “not found” as success, so retries are safe. Monitor the `Bible Study Import Cleanup` component in system events for completed/error batches.

Series archive and restore are real backend transitions:

- Archive changes the series status to `Archived`.
- Restore changes an archived series back to `Active`.
- Individual lessons are not deleted.
- Public/member visibility remains subject to existing lesson publication status.
