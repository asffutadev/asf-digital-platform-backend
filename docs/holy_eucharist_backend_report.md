# Holy Eucharist PDF Ingestion and Backend Contract

## Architecture findings

- Backend: TypeScript, Express 5, PostgreSQL, Drizzle ORM.
- Authentication: active sessions are read from the `asf_session` cookie by `requireAuth`.
- Authorization: `requireOffice("publicity-coordinator")` checks the user's assigned executive office. No separate Holy Eucharist role or module existed.
- Upload/storage: Multer memory uploads, `file-type` content detection, and the shared media provider. Cloudinary stores PDFs as raw media; `media_assets` records their URL, provider ID, filename, MIME type, size, tags, and uploader.
- API conventions: success responses use `{ success, data, message, meta? }`; failures use `{ success: false, error: { code, message, details } }`.
- Existing CMS and Bible Study models use relational records with JSONB for nested content. No frontend source or Holy Eucharist implementation was present in this backend workspace.

## Source PDF inspection and scope

The supplied PDF was parsed with the repository's installed `pdf-parse` library. It contains 29 pages. The member reading order starts at **The Preparation** (page 2) and ends with the dismissal (page 29); the cover remains available through the archived original PDF.

The extracted top-level order is:

1. The Preparation (pages 2–8), including the Collect for Purity.
2. The Ministry of the Word (pages 8–10).
3. The Intercession (pages 10–18).
4. The Ministry of the Sacrament (pages 18–29), ending with dismissal.

Seasonal opening material present in the source is preserved and tagged: Advent/Lent, Christmas, Easter Day to Pentecost, and Pentecost. The PDF refers to the Collect for the Day and Proper Prefaces but does not provide their variable wording. The extraction preserves the source instructions, flags these passages for review, and does not invent missing text.

The source contains multiple `OR` markers, including in the Act of Penitence, Intercession, Peace, preparation of the gifts, Eucharistic prayers, distribution, post-communion, and dismissal. Some marker boundaries do not identify their branch scope unambiguously. Extraction keeps the original marker and surrounding blocks in order and flags unresolved markers for coordinator grouping. The source does not identify a primary branch; approval requires an administrator to choose exactly one enabled primary branch. Disabled branches remain stored.

## Content and persistence model

Migration `0046_holy_eucharist_content_management.sql` adds:

- `holy_eucharist_documents`: stable document identity and title.
- `holy_eucharist_versions`: version number, draft/approved/published/archived state, structured JSONB content, extraction warnings, source checksum/page count, original PDF asset, and creator/approver timestamps. A partial unique index permits one published version per document.
- `holy_eucharist_activation`: singleton activation window with server-generated `enabled_at`, `expires_at`, early `disabled_at`, and updater.

The JSONB tree is versioned and validated at the API boundary. It has ordered sections and recursive nodes for headings, source text, speaker lines, rubrics, unresolved alternative markers, and reviewed alternative groups. Nodes retain page ranges, seasonal tags, and review flags. A reviewed alternative group stores ordered branches with `enabled`, `primary`, and child nodes. The source PDF remains a separate `media_assets` record and is never replaced by extracted text.

Upload creates a **draft**. Saving corrections does not approve or publish it. Approval is blocked while any review flag or ungrouped alternative remains, or unless every alternative group has exactly one enabled primary. Publishing is a separate coordinator action; a previous published version is retained as archived. Activation is independent of publication and can be disabled without deleting content.

## API contract

All routes are under `/api/holy-eucharist`. Authentication uses the existing `asf_session` cookie; browser clients use `credentials: "include"`.

| Method and path | Access | Request | Response |
|---|---|---|---|
| `POST /admin/versions` | Authenticated Publicity Coordinator | `multipart/form-data`, required `file` PDF, max 10 MiB and 100 pages | `201 ApiSuccess<{ version: HolyEucharistVersionDetail; extractionWarnings: string[] }>` |
| `GET /admin/versions?page=1&limit=20` | Coordinator | Optional pagination | `ApiSuccess<HolyEucharistVersionSummary[]>`, `meta.total/page/limit` |
| `GET /admin/versions/:id` | Coordinator | UUID path ID | `ApiSuccess<HolyEucharistVersionDetail>`; includes original PDF URL and editable draft content |
| `POST /admin/versions/:id/revise` | Coordinator | No body | `201 ApiSuccess<HolyEucharistVersionDetail>`; creates a new draft from the selected version |
| `PUT /admin/versions/:id` | Coordinator | `{ "content": HolyEucharistContent }` | `ApiSuccess<HolyEucharistVersionDetail>`; drafts only |
| `POST /admin/versions/:id/approve` | Coordinator | No body | `ApiSuccess<HolyEucharistVersionDetail>` |
| `POST /admin/versions/:id/publish` | Coordinator | No body | `ApiSuccess<HolyEucharistVersionDetail>` |
| `GET /admin/activation` | Coordinator | No body | `ApiSuccess<ActivationState>` |
| `PUT /admin/activation` | Coordinator | `{ "enabled": true }` or `{ "enabled": false }` | `ApiSuccess<ActivationState>`; enable requires a published version |
| `GET /availability` | Authenticated member | No body | `ApiSuccess<ActivationState>` |
| `GET /` | Authenticated member | No body | `ApiSuccess<PublishedHolyEucharist>` only while enabled and unexpired |

Activation request timestamps are not accepted from clients. Enable records database-server time and sets expiry to 48 hours later; another enable starts a new 48-hour window. Disable records server time immediately. Member content reads check the expiry against database `now()` and return HTTP `503` with `HOLY_EUCHARIST_UNAVAILABLE` if disabled, expired, or unpublished.

### TypeScript content shape

```ts
type HolyEucharistVersionStatus = "draft" | "approved" | "published" | "archived";
type HolyEucharistSeason = "advent" | "lent" | "christmas" | "easter" | "pentecost";

interface HolyEucharistPageRange {
  startPage: number;
  endPage: number;
}

interface HolyEucharistNodeBase {
  id: string;
  order: number;
  sourcePageRange: HolyEucharistPageRange | null;
  seasonTags: HolyEucharistSeason[];
  needsReview: boolean;
  reviewNotes: string[];
}

type HolyEucharistNode =
  | (HolyEucharistNodeBase & { type: "heading" | "text" | "rubric" | "alternative_marker"; text: string })
  | (HolyEucharistNodeBase & { type: "speaker_line"; speaker: string; text: string })
  | (HolyEucharistNodeBase & { type: "alternative_group"; label: string; branches: HolyEucharistAlternativeBranch[] });

interface HolyEucharistAlternativeBranch {
  id: string;
  label: string;
  order: number;
  enabled: boolean;
  primary: boolean;
  nodes: HolyEucharistNode[];
}

interface HolyEucharistSection {
  id: string;
  title: string;
  kind: "main_order" | "seasonal" | "other";
  order: number;
  sourcePageRange: HolyEucharistPageRange | null;
  seasonTags: HolyEucharistSeason[];
  nodes: HolyEucharistNode[];
}

interface HolyEucharistContent {
  schemaVersion: 1;
  sections: HolyEucharistSection[];
}

interface HolyEucharistVersionSummary {
  id: string;
  document: { id: string; slug: string; title: string };
  version: number;
  status: "draft" | "approved" | "published" | "archived";
  pageCount: number;
  sha256: string;
  originalPdf: {
    id: string;
    filename: string | null;
    mimeType: string;
    bytes: number;
    resourceType: string;
    format: string;
  };
  createdBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface HolyEucharistVersionDetail extends HolyEucharistVersionSummary {
  originalPdf: HolyEucharistVersionSummary["originalPdf"] & {
    provider: string;
    publicId: string;
    url: string;
  };
  content: HolyEucharistContent;
  extractionWarnings: string[];
}

interface ActivationState {
  available: boolean;
  enabledAt: string | null;
  expiresAt: string | null;
  disabledAt: string | null;
}

interface PublishedHolyEucharist {
  document: { slug: string; title: string };
  version: { number: number; publishedAt: string | null };
  activation: { enabledAt: string | null; expiresAt: string | null };
  content: HolyEucharistContent;
}

interface ApiSuccess<T> {
  success: true;
  data: T;
  message: string;
  meta?: { total: number; page: number; limit: number };
}
```

### Representative response examples

Import response (source wording is intentionally omitted from this documentation):

```json
{
  "success": true,
  "message": "Holy Eucharist PDF imported for review",
  "data": {
    "version": {
      "id": "<uuid>",
      "version": 1,
      "status": "draft",
      "pageCount": 29,
      "sha256": "<64-character-sha256>",
      "content": {
        "schemaVersion": 1,
        "sections": [{
          "id": "<uuid>",
          "title": "<section heading>",
          "kind": "main_order",
          "order": 0,
          "sourcePageRange": { "startPage": 2, "endPage": 8 },
          "seasonTags": [],
          "nodes": [{
            "id": "<uuid>",
            "type": "speaker_line",
            "speaker": "President",
            "text": "<unaltered source line>",
            "order": 0,
            "sourcePageRange": { "startPage": 2, "endPage": 2 },
            "seasonTags": [],
            "needsReview": false,
            "reviewNotes": []
          }]
        }]
      },
      "extractionWarnings": ["<review warnings>"],
      "originalPdf": {
        "filename": "anglican-holy-communion.pdf",
        "mimeType": "application/pdf",
        "resourceType": "raw",
        "url": "<provider secure URL>"
      }
    },
    "extractionWarnings": ["<review warnings>"]
  }
}
```

Availability and member content:

```json
{
  "success": true,
  "data": {
    "available": true,
    "enabledAt": "<server timestamp>",
    "expiresAt": "<server timestamp>",
    "disabledAt": null
  }
}
```

```json
{
  "success": true,
  "data": {
    "document": { "slug": "anglican-holy-communion", "title": "The Order for Holy Communion or the Eucharist" },
    "version": { "number": 1, "publishedAt": "<server timestamp>" },
    "activation": { "enabledAt": "<server timestamp>", "expiresAt": "<server timestamp>" },
    "content": {
      "schemaVersion": 1,
      "sections": [{
        "id": "<uuid>",
        "title": "<section heading>",
        "kind": "main_order",
        "order": 0,
        "sourcePageRange": { "startPage": 2, "endPage": 8 },
        "seasonTags": [],
        "nodes": [{
          "id": "<uuid>",
          "type": "alternative_group",
          "label": "<reviewed group label>",
          "order": 1,
          "sourcePageRange": { "startPage": 3, "endPage": 5 },
          "seasonTags": [],
          "needsReview": false,
          "reviewNotes": [],
          "branches": [{
            "id": "<uuid>",
            "label": "<primary alternative label>",
            "order": 0,
            "enabled": true,
            "primary": true,
            "nodes": [{
              "id": "<uuid>",
              "type": "text",
              "text": "<unaltered source text>",
              "order": 0,
              "sourcePageRange": { "startPage": 3, "endPage": 3 },
              "seasonTags": [],
              "needsReview": false,
              "reviewNotes": []
            }]
          }]
        }]
      }]
    }
  }
}
```

Clients should render sections/nodes by `order`, retain source-page provenance, display the selected enabled primary branch first, then offer other enabled branches through “More options”. Disabled branches remain in version content but are not shown to members.

### Errors

- `400`: `NO_FILE`, `EMPTY_FILE`, `MIME_EXTENSION_MISMATCH`, `INVALID_PDF`, `FILE_TOO_LARGE`, `PAGE_LIMIT_EXCEEDED`, `PDF_EXTRACTION_FAILED`, `VALIDATION_ERROR`, `INVALID_ID_FORMAT`.
- `401`: existing `NO_SESSION`, `INVALID_SESSION`.
- `403`: existing `OFFICE_REQUIRED` for coordinator-only routes.
- `404`: `HOLY_EUCHARIST_VERSION_NOT_FOUND`.
- `409`: `HOLY_EUCHARIST_VERSION_NOT_EDITABLE`, `HOLY_EUCHARIST_VERSION_NOT_APPROVABLE`, `HOLY_EUCHARIST_VERSION_NOT_PUBLISHABLE`, `HOLY_EUCHARIST_REVIEW_REQUIRED`, `HOLY_EUCHARIST_NOT_PUBLISHED`.
- `503`: `HOLY_EUCHARIST_UNAVAILABLE` for member content while unavailable.

## Implementation and verification status

Implemented: Drizzle schema and migration file, authenticated coordinator routes, PDF type/size/page validation, ordered text extraction with speaker/rubric/heading classification, source-page provenance, seasonal tags, review flags, original-PDF archive metadata, draft/revise/edit/approve/publish lifecycle, alternative validation, audit records, and 48-hour server-timed activation.

Validation results:

- `npx tsc --noEmit`: passed.
- `npm run build`: passed.
- `npx vitest run tests/holyEucharist.test.ts tests/holyEucharist.service.test.ts`: passed, 6 tests. The supplied source PDF extracts as 29 pages with the expected four top-level sections; a full line-by-line assertion confirms that text from The Preparation through the final dismissal remains in source order. Tests also cover speaker labels, alternatives/review flags, season tags, alternative primary/visibility validation, expiry/early-disable behavior, original-file metadata, and cleanup if database persistence fails.
- `npx drizzle-kit check`: passed.
- `git diff --check`: passed.

The Cloudinary integration test mocks the media provider and verifies the raw resource type, Holy Eucharist folder, filename, checksum, and compensating deletion path; it makes no provider request.

## Isolated verification update — 2026-06-02 (historical status)

- Migration `0046` was applied to the isolated `.env.test` Neon branch only. Its journal hash and complete table, column, constraint, foreign-key, and index definitions were verified. It was not applied to production.
- A disposable local PostgreSQL cluster applied the complete migration chain `0000`–`0046`; it was stopped and removed after verification.
- The Holy Eucharist API routes and persistence were exercised against the isolated test database. The test suite also verified rollback after a database insertion failure, with the media provider mocked.
- The database-backed activation test exposed a raw `now()` decoding issue. Availability now uses PostgreSQL-side comparison, and the 48-hour activation/early-disable lifecycle passes.
- Production identity and journal were checked read-only. The production branch remains at migration `0044`; `0046` is not recorded and no Holy Eucharist tables exist there.
- No production recovery point could be verified. Production migration and deployment are therefore blocked; do not deploy code that depends on `holy_eucharist_*` tables until recovery is verified.
- Test cleanup was verified read-only: zero Holy Eucharist document/version/activation rows, generated test users, and test media assets remained.
- No production API request, application-data write, migration `0046`, deployment, or live Cloudinary request was performed for this feature.

See [HOLY_EUCHARIST_BACKEND_VERIFICATION.md](./HOLY_EUCHARIST_BACKEND_VERIFICATION.md) for database identity, execution history, verification details, and final command results. The exact client contract is in [HOLY_EUCHARIST_FRONTEND_INTEGRATION.md](./HOLY_EUCHARIST_FRONTEND_INTEGRATION.md).

## Production migration update — 2026-12-10

- The user reported a manual production snapshot (`production`, around `2026-12-10 11:57 UTC`; reported size `111.36 MB`) and confirmed recovery was verified. The snapshot itself was not independently inspected in this environment.
- With explicit approval for both pending migrations, `npx drizzle-kit migrate` ran against the verified production `.env` target and applied `0045` followed by `0046`.
- Read-only verification confirmed journal rows `id=112`/`id=113` match the local `0045`/`0046` migration hashes, `bible_studies.source_page_range` exists, and all Holy Eucharist schema objects exist.
- The new Holy Eucharist tables remain empty. No Holy Eucharist content, production API request, Cloudinary request, or deployment was performed.
- `.env` was not changed. The application deployment is separate and was not performed.

Production schema migration is now verified. Holy Eucharist content persistence is verified on the isolated test branch only; production content persistence and frontend implementation/visual integration remain unverified because no frontend workspace was available.
