# Holy Eucharist Frontend Integration Contract

Base path: `/api/holy-eucharist`

The backend is authoritative for persistence, publication, and availability. All endpoints require the existing `asf_session` cookie. Send browser requests with `credentials: "include"`. Admin endpoints additionally require the user's `publicity-coordinator` office.

## Shared response types

```ts
type HolyEucharistVersionStatus = "draft" | "approved" | "published" | "archived";
type HolyEucharistSeason = "advent" | "lent" | "christmas" | "easter" | "pentecost";
type ISODateTime = string;

interface ApiSuccess<T> {
  success: true;
  data: T;
  message: string;
  meta?: { total?: number; page?: number; limit?: number };
}

interface ApiError {
  success: false;
  error: {
    code: string;
    message: string;
    details: unknown | null;
  };
}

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

interface HolyEucharistHeadingNode extends HolyEucharistNodeBase {
  type: "heading";
  text: string;
}

interface HolyEucharistTextNode extends HolyEucharistNodeBase {
  type: "text";
  text: string;
}

interface HolyEucharistSpeakerNode extends HolyEucharistNodeBase {
  type: "speaker_line";
  speaker: string;
  text: string;
}

interface HolyEucharistRubricNode extends HolyEucharistNodeBase {
  type: "rubric";
  text: string;
}

interface HolyEucharistAlternativeMarkerNode extends HolyEucharistNodeBase {
  type: "alternative_marker";
  text: string;
}

interface HolyEucharistAlternativeBranch {
  id: string;
  label: string;
  order: number;
  enabled: boolean;
  primary: boolean;
  nodes: HolyEucharistNode[];
}

interface HolyEucharistAlternativeGroupNode extends HolyEucharistNodeBase {
  type: "alternative_group";
  label: string;
  branches: HolyEucharistAlternativeBranch[];
}

type HolyEucharistNode =
  | HolyEucharistHeadingNode
  | HolyEucharistTextNode
  | HolyEucharistSpeakerNode
  | HolyEucharistRubricNode
  | HolyEucharistAlternativeMarkerNode
  | HolyEucharistAlternativeGroupNode;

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

interface HolyEucharistOriginalPdf {
  id: string;
  filename: string | null;
  mimeType: string;
  bytes: number;
  resourceType: string;
  format: string;
}

interface HolyEucharistVersionSummary {
  id: string;
  document: { id: string; slug: string; title: string };
  version: number;
  status: HolyEucharistVersionStatus;
  pageCount: number;
  sha256: string;
  originalPdf: HolyEucharistOriginalPdf;
  createdBy: string;
  approvedBy: string | null;
  approvedAt: ISODateTime | null;
  publishedAt: ISODateTime | null;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

interface HolyEucharistVersionDetail extends HolyEucharistVersionSummary {
  originalPdf: HolyEucharistOriginalPdf & {
    provider: string;
    publicId: string;
    url: string;
  };
  content: HolyEucharistContent;
  extractionWarnings: string[];
}

interface HolyEucharistActivationState {
  available: boolean;
  enabledAt: ISODateTime | null;
  expiresAt: ISODateTime | null;
  disabledAt: ISODateTime | null;
}

interface PublishedHolyEucharist {
  document: { slug: string; title: string };
  version: { number: number; publishedAt: ISODateTime | null };
  activation: { enabledAt: ISODateTime | null; expiresAt: ISODateTime | null };
  content: HolyEucharistContent;
}
```

All `id` values are UUID strings. Date values are serialized as ISO timestamps. JSON content fields are required unless their type explicitly includes `null`; do not omit `sourcePageRange`, `seasonTags`, `needsReview`, or `reviewNotes`. The API rejects extra properties in content objects.

## Routes

| Method and path | Access | Request | Success |
|---|---|---|---|
| `GET /availability` | Authenticated member | No body | `200 ApiSuccess<HolyEucharistActivationState>` |
| `GET /` | Authenticated member | No body | `200 ApiSuccess<PublishedHolyEucharist>` while enabled and unexpired |
| `POST /admin/versions` | Publicity Coordinator | Multipart `file`; PDF, max 10 MiB and 100 pages | `201 ApiSuccess<{ version: HolyEucharistVersionDetail; extractionWarnings: string[] }>` |
| `GET /admin/versions?page=1&limit=20` | Publicity Coordinator | Optional `page` (default 1) and `limit` (default 20, max 100) | `200 ApiSuccess<HolyEucharistVersionSummary[]>` with pagination `meta` |
| `GET /admin/versions/:id` | Publicity Coordinator | UUID path ID | `200 ApiSuccess<HolyEucharistVersionDetail>` |
| `POST /admin/versions/:id/revise` | Publicity Coordinator | No body | `201 ApiSuccess<HolyEucharistVersionDetail>` |
| `PUT /admin/versions/:id` | Publicity Coordinator | `{ "content": HolyEucharistContent }` only | `200 ApiSuccess<HolyEucharistVersionDetail>` |
| `POST /admin/versions/:id/approve` | Publicity Coordinator | No body | `200 ApiSuccess<HolyEucharistVersionDetail>` |
| `POST /admin/versions/:id/publish` | Publicity Coordinator | No body | `200 ApiSuccess<HolyEucharistVersionDetail>` |
| `GET /admin/activation` | Publicity Coordinator | No body | `200 ApiSuccess<HolyEucharistActivationState>` |
| `PUT /admin/activation` | Publicity Coordinator | `{ "enabled": true }` or `{ "enabled": false }` | `200 ApiSuccess<HolyEucharistActivationState>` |

No separate reject, delete, or original-PDF retrieval route exists for this feature. The admin version detail includes the archived original PDF URL. Member responses do not include the source PDF URL.

## Request examples

### Upload an approved source PDF for review

```ts
const form = new FormData();
form.append("file", pdfFile);

const response = await fetch("/api/holy-eucharist/admin/versions", {
  method: "POST",
  credentials: "include",
  body: form,
});
```

Do not set the multipart `Content-Type` header manually. The browser must add its boundary. Upload checks the filename extension, declared MIME type, PDF signature, size, and page count. It creates a draft; it does not approve, publish, or activate content.

### Update reviewed content

```json
{
  "content": {
    "schemaVersion": 1,
    "sections": [
      {
        "id": "<uuid>",
        "title": "<reviewed section title>",
        "kind": "main_order",
        "order": 0,
        "sourcePageRange": { "startPage": 2, "endPage": 8 },
        "seasonTags": [],
        "nodes": [
          {
            "id": "<uuid>",
            "type": "alternative_group",
            "label": "<reviewed group label>",
            "order": 0,
            "sourcePageRange": { "startPage": 3, "endPage": 5 },
            "seasonTags": [],
            "needsReview": false,
            "reviewNotes": [],
            "branches": [
              {
                "id": "<uuid>",
                "label": "<primary option>",
                "order": 0,
                "enabled": true,
                "primary": true,
                "nodes": [
                  {
                    "id": "<uuid>",
                    "type": "speaker_line",
                    "speaker": "President",
                    "text": "<unaltered reviewed source text>",
                    "order": 0,
                    "sourcePageRange": { "startPage": 3, "endPage": 3 },
                    "seasonTags": [],
                    "needsReview": false,
                    "reviewNotes": []
                  }
                ]
              },
              {
                "id": "<uuid>",
                "label": "<preserved additional option>",
                "order": 1,
                "enabled": false,
                "primary": false,
                "nodes": [
                  {
                    "id": "<uuid>",
                    "type": "text",
                    "text": "<unaltered source text>",
                    "order": 0,
                    "sourcePageRange": { "startPage": 4, "endPage": 4 },
                    "seasonTags": [],
                    "needsReview": false,
                    "reviewNotes": []
                  }
                ]
              }
            ]
          }
        ]
      }
    ]
  }
}
```

This example uses placeholders, not liturgical wording. `alternative_group` requires at least two branches. Each branch has ordered recursive nodes and an `enabled` flag. Exactly one enabled branch must be marked `primary` at approval/publication; disabled branches remain in stored content. Review also fails for unresolved `needsReview` flags or ungrouped alternative markers.

### Enable or disable member access

```json
{ "enabled": true }
```

```json
{ "enabled": false }
```

No client timestamp is accepted. Enabling requires a published version, uses database-server time, and lasts 48 hours. A subsequent enable starts a new 48-hour interval. Disable takes effect immediately; content and versions remain stored.

## Response examples

### Upload response

```json
{
  "success": true,
  "message": "Holy Eucharist PDF imported for review",
  "data": {
    "version": {
      "id": "<uuid>",
      "document": {
        "id": "<uuid>",
        "slug": "anglican-holy-communion",
        "title": "The Order for Holy Communion or the Eucharist"
      },
      "version": 1,
      "status": "draft",
      "pageCount": 29,
      "sha256": "<64-character-sha256>",
      "originalPdf": {
        "id": "<uuid>",
        "filename": "anglican-holy-communion.pdf",
        "mimeType": "application/pdf",
        "bytes": 123456,
        "resourceType": "raw",
        "format": "pdf",
        "provider": "cloudinary",
        "publicId": "<provider-id>",
        "url": "<provider-secure-url>"
      },
      "createdBy": "<uuid>",
      "approvedBy": null,
      "approvedAt": null,
      "publishedAt": null,
      "createdAt": "<ISO timestamp>",
      "updatedAt": "<ISO timestamp>",
      "content": {
        "schemaVersion": 1,
        "sections": [
          {
            "id": "<uuid>",
            "title": "<extracted section heading>",
            "kind": "main_order",
            "order": 0,
            "sourcePageRange": { "startPage": 2, "endPage": 8 },
            "seasonTags": [],
            "nodes": [
              {
                "id": "<uuid>",
                "type": "heading",
                "text": "<unaltered extracted heading>",
                "order": 0,
                "sourcePageRange": { "startPage": 2, "endPage": 2 },
                "seasonTags": [],
                "needsReview": false,
                "reviewNotes": []
              }
            ]
          }
        ]
      },
      "extractionWarnings": ["<manual review warning>"]
    },
    "extractionWarnings": ["<manual review warning>"]
  }
}
```

### Version list

```http
GET /api/holy-eucharist/admin/versions?page=1&limit=20
```

```json
{
  "success": true,
  "message": "Holy Eucharist versions retrieved",
  "data": [
    {
      "id": "<uuid>",
      "document": {
        "id": "<uuid>",
        "slug": "anglican-holy-communion",
        "title": "The Order for Holy Communion or the Eucharist"
      },
      "version": 1,
      "status": "draft",
      "pageCount": 29,
      "sha256": "<64-character-sha256>",
      "originalPdf": {
        "id": "<uuid>",
        "filename": "anglican-holy-communion.pdf",
        "mimeType": "application/pdf",
        "bytes": 123456,
        "resourceType": "raw",
        "format": "pdf"
      },
      "createdBy": "<uuid>",
      "approvedBy": null,
      "approvedAt": null,
      "publishedAt": null,
      "createdAt": "<ISO timestamp>",
      "updatedAt": "<ISO timestamp>"
    }
  ],
  "meta": { "total": 1, "page": 1, "limit": 20 }
}
```

### Version retrieval, review update, revise, approve, and publish

`GET /admin/versions/:id`, `PUT /admin/versions/:id`, `POST /admin/versions/:id/revise`, `POST /admin/versions/:id/approve`, and `POST /admin/versions/:id/publish` return the version object under `data`. A detail response is a `HolyEucharistVersionDetail`; the list response uses `HolyEucharistVersionSummary`. Revise returns `201` and creates a new draft that retains the source PDF association. Approval and publication are distinct steps; publication archives the previous published version.

### Availability and member content

Availability (`GET /availability`, `GET /admin/activation`) returns:

```json
{
  "success": true,
  "message": "Holy Eucharist availability retrieved",
  "data": {
    "available": false,
    "enabledAt": null,
    "expiresAt": null,
    "disabledAt": null
  }
}
```

Member content (`GET /`) returns:

```json
{
  "success": true,
  "message": "Holy Eucharist content retrieved",
  "data": {
    "document": {
      "slug": "anglican-holy-communion",
      "title": "The Order for Holy Communion or the Eucharist"
    },
    "version": { "number": 1, "publishedAt": "<ISO timestamp>" },
    "activation": {
      "enabledAt": "<ISO timestamp>",
      "expiresAt": "<ISO timestamp>"
    },
    "content": {
      "schemaVersion": 1,
      "sections": [
        {
          "id": "<uuid>",
          "title": "<published section heading>",
          "kind": "main_order",
          "order": 0,
          "sourcePageRange": { "startPage": 2, "endPage": 8 },
          "seasonTags": [],
          "nodes": [
            {
              "id": "<uuid>",
              "type": "text",
              "text": "<unaltered published source text>",
              "order": 0,
              "sourcePageRange": { "startPage": 2, "endPage": 2 },
              "seasonTags": [],
              "needsReview": false,
              "reviewNotes": []
            }
          ]
        }
      ]
    }
  }
}
```

Render sections and nodes by ascending `order`. For each alternative group, show the enabled primary first and expose other enabled branches using a “More options” interaction. Disabled branches are preserved in admin content and omitted from member content. Keep speaker labels, rubrics, seasonal tags, and source-page provenance with their blocks.

## Error contract

All errors use:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid Holy Eucharist content",
    "details": {}
  }
}
```

| HTTP | Codes / conditions |
|---|---|
| `400` | `NO_FILE`, `EMPTY_FILE`, `MIME_EXTENSION_MISMATCH`, `INVALID_PDF`, `FILE_TOO_LARGE`, `PAGE_LIMIT_EXCEEDED`, `PDF_EXTRACTION_FAILED`, `INVALID_FILE`, `VALIDATION_ERROR`, `INVALID_ID_FORMAT` |
| `401` | Existing auth codes `NO_SESSION`, `INVALID_SESSION` |
| `403` | `OFFICE_REQUIRED` for admin routes; existing inactive-account or password-change access rules also apply |
| `404` | `HOLY_EUCHARIST_VERSION_NOT_FOUND` |
| `409` | `HOLY_EUCHARIST_VERSION_NOT_EDITABLE`, `HOLY_EUCHARIST_VERSION_NOT_APPROVABLE`, `HOLY_EUCHARIST_VERSION_NOT_PUBLISHABLE`, `HOLY_EUCHARIST_REVIEW_REQUIRED`, `HOLY_EUCHARIST_NOT_PUBLISHED` |
| `503` | `HOLY_EUCHARIST_UNAVAILABLE` when the member feature is disabled, expired, or has no active published version |
| `500` | `INTERNAL_ERROR` for unexpected persistence/provider errors |

Validation errors return field details where available. UI should preserve an editable draft after `409 HOLY_EUCHARIST_REVIEW_REQUIRED` and present its `details.issues` to the coordinator. A `503` from member content should be handled as unavailable, not as missing content.

## Operational notes for the client

- Admin preview and management routes remain available while member activation is off.
- Do not infer activation from local time or persist client-generated expiry timestamps.
- Extraction preserves source text and reading order; ambiguous alternative groups and missing variable texts require coordinator review. Do not paraphrase, auto-correct, or invent source content.
- The source material includes seasonal passages. The backend preserves season tags; a separate seasonal-management UI is not part of this integration.
- No frontend repository was available during backend verification; integrate and visually validate this contract in the frontend workspace.
