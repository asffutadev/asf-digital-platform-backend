# Bible Study PDF Preview — Frontend Handover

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
