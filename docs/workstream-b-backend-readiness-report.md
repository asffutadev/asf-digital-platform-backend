# Workstream B Backend Readiness Review

## Executive summary

This review is based on the backend source, migrations, tests, and the existing [ASF R4 report](./ASF_R4_REPORT.md). No frontend code was changed, and no database or deployment action was performed for this review.

**Public read endpoints:** Implemented and documented test-branch verification exists. They are unauthenticated and can be fetched from browser origins allowed by backend CORS.

**Important restriction gap:** The server does **not** reject creating or editing a restricted-audience announcement with `isPublic: true`. Public read endpoints do exclude those announcements, even if the stored flag is true. If rejecting that combination on write is a required policy, that work remains outstanding before the complete checklist can be signed off.

**Deployment:** Production deployment is not confirmed. The existing R4 report says the test branch was separate from production and that production was not changed. The current checkout contains uncommitted changes. Treat the features as implemented and test-branch verified, not confirmed production-deployed.

## 1. Announcement `isPublic` persistence

### Findings

- The Drizzle schema has `announcements.isPublic` mapped to `is_public`, a non-null boolean defaulting to `false`: [announcements.ts](../src/db/schema/announcements.ts).
- Migration [0038_sour_dragon_lord.sql](../src/db/migrations/0038_sour_dragon_lord.sql) adds `is_public BOOLEAN NOT NULL DEFAULT false` (with `IF NOT EXISTS`). Existing rows therefore receive `false` when this migration adds the column.
- The create schema accepts `isPublic` as a boolean and defaults it to false. The edit schema is a partial version of the same fields, so it accepts either boolean value when supplied: [announcements.validation.ts](../src/modules/announcements/announcements.validation.ts).
- The create service copies the parsed value into the insert, and the edit service forwards a supplied `isPublic` to the repository update. The response mapper reads the stored value from the announcement row: [announcements.service.ts](../src/modules/announcements/announcements.service.ts).
- Creation returns the value in the normal announcement response. Editing is permitted for Draft and Revision Requested announcements; editing sets the record back to Draft. Published announcements cannot be directly edited under the current workflow.

**Conclusion:** New records and eligible existing records can persist `isPublic: true` or `false`, and normal announcement retrieval returns the saved value. Existing rows default to false when `0038` adds the column; no migration automatically makes old announcements public.

**Evidence limitation:** The checked-in announcement API tests cover create/edit workflows, and the public endpoint test inserts both public and non-public fixtures, but the existing test suite does not appear to include a dedicated create → read and edit → read API round-trip assertion for both boolean values. The persistence behavior above is confirmed by the schema and create/update code paths, not by a new round-trip test run in this review.

## 2. Member-targeted announcement restrictions

### Actual write validation

The announcement audience model has `gender`, `subgroups`, and `levels`; it has no explicit `members` or `executives` audience field. Its strict schema rejects unknown audience properties, including an `executives` property. It does not, however, reject a supported restricted audience when `isPublic` is true.

For example, an authorized Publicity Coordinator can send this combination (with otherwise valid required fields):

```json
{
  "title": "Targeted notice",
  "message": "For a restricted audience",
  "isUrgent": true,
  "isPublic": true,
  "audience": {
    "gender": ["Female"],
    "subgroups": [],
    "levels": []
  }
}
```

The current create and edit schemas have no cross-field rule forbidding it. Therefore:

- **Does the backend reject it?** No.
- **Can a direct authenticated API request save it?** Yes, for a user authorized to create/edit announcements. The direct request is subject to the same current schema and permissions as frontend requests.
- **Can it leak through public announcement list/detail endpoints?** The inspected query predicates exclude it. Public queries require `is_public = true` **and** empty `gender`, `subgroups`, and `levels` arrays. A restricted item is filtered from both public list and public detail, regardless of its saved `isPublic` value.

The existing public endpoint integration test inserts a published targeted announcement fixture directly into the database with `isPublic: true` and asserts it is absent from the public response. This verifies read-side filtering, not write-side rejection.

**Recommendation:** If “targeted announcements cannot be public” means the database record itself must never combine those fields, add server-side cross-field validation to both create and edit schemas and add direct-API tests. Read-side filtering is a separate protection and is present today.

## 3. Registration password enforcement

- `POST /api/auth/register` uses a Zod password rule of at least eight characters: [auth.validation.ts](../src/modules/auth/auth.validation.ts), [auth.routes.ts](../src/modules/auth/auth.routes.ts).
- Passwords shorter than eight characters are rejected with HTTP 400 and `VALIDATION_ERROR`.
- The existing Auth integration test specifically expects a seven-character registration password to fail and an eight-character password to succeed.
- This is registration request validation; it does not rewrite, invalidate, or re-hash existing accounts.
- Login validation remains `password: z.string().min(1)`. It continues to verify supplied credentials through the existing login service. No eight-character minimum was added to login.

**Conclusion:** New registrations enforce the frontend's eight-character minimum. Existing accounts are unaffected, and login behavior remains unchanged.

## 4. Existing internal `/api/events` contract

The backend's authenticated internal Events API continues to accept the API fields `guestMinister` and `programType`. The request schema is strict and does not accept `speaker` or `category` in their place: [events.validation.ts](../src/modules/events/events.validation.ts).

Backend storage mapping is:

- API `guestMinister` → database `events.speaker`
- API `programType: "Physical"` → database `events.mode: "In-Person"`
- API `programType: "Online"` → database `events.mode: "Online / Zoom"`
- Database `events.category` is a distinct field and defaults to `"Fellowship"` on create; it is not the storage mapping for `programType`.

The response maps storage back to `guestMinister` and `programType`: [events.service.ts](../src/modules/events/events.service.ts). Existing tests assert create/update request and response behavior in [events.test.ts](../tests/events.test.ts).

**Compatibility note:** If `guestMinister → speaker` and `programType → category` describes a frontend-to-backend request transformation, it is **not compatible** with the current API. Send `guestMinister` and `programType` as the API property names. The internal database mapping is handled by the backend.

Representative existing request:

```http
POST /api/events
Cookie: asf_session=<session-cookie>
Content-Type: application/json
```

```json
{
  "title": "Youth Retreat",
  "startTime": "2027-03-15T08:00:00.000Z",
  "location": "ASF Fellowship Hall",
  "description": "A program description.",
  "guestMinister": "Guest Minister",
  "programType": "Physical"
}
```

Representative response data:

```json
{
  "id": "<event-uuid>",
  "title": "Youth Retreat",
  "startTime": "2027-03-15T08:00:00.000Z",
  "location": "ASF Fellowship Hall",
  "description": "A program description.",
  "guestMinister": "Guest Minister",
  "programType": "Physical",
  "imageAssetId": null,
  "imageUrl": null,
  "status": "Draft",
  "archived": false,
  "createdBy": "<user-uuid>",
  "createdAt": "<timestamp>",
  "updatedAt": "<timestamp>"
}
```

This is the internal API response shape; public program responses intentionally use a smaller shape and expose published Active programs as `status: "Published"`.

## 5. Public endpoints for Workstream B

### URLs and query parameters

The router is mounted at `/api/public` in [app.ts](../src/app.ts). Public routes do not use `requireAuth`: [public.routes.ts](../src/modules/public/public.routes.ts).

| Method and URL | Query parameters |
|---|---|
| `GET /api/public/programs` | `when=upcoming\|past` (default `upcoming`), `page` (default 1, minimum 1), `limit` (default 20, range 1–50) |
| `GET /api/public/programs/:id` | None |
| `GET /api/public/announcements` | `page` (default 1, minimum 1), `limit` (default 20, range 1–50) |
| `GET /api/public/announcements/:id` | None |

Unsupported query parameters are rejected by the strict Zod schemas. List responses use `success`, `data`, `message`, and pagination `meta`.

### Upcoming and past semantics

The query in [public.repository.ts](../src/modules/public/public.repository.ts) implements:

- `when=upcoming`: only database `Active` programs with `startTime >= now`. Cancelled programs never appear in upcoming results, regardless of their start time. The public response maps `Active` to `"Published"`.
- `when=past`: database `Active` **or** `Cancelled` programs with `startTime < now`. Active rows are returned as `"Published"`; cancelled rows retain `"Cancelled"`.
- Past rows are ordered by ascending start time (oldest first).

### Representative verified response shapes

These are representative examples with placeholder IDs/timestamps, not captures from the production server. The exact keys and filtering behavior are asserted by the existing public endpoint integration tests; that test's recorded result is in [ASF_R4_REPORT.md](./ASF_R4_REPORT.md).

`GET /api/public/programs?when=upcoming&page=1&limit=20`:

```json
{
  "success": true,
  "data": [
    {
      "id": "<event-uuid>",
      "title": "Public Program",
      "startTime": "2026-12-15T10:00:00.000Z",
      "location": "FUTA",
      "description": "Public description",
      "guestMinister": "Guest Minister",
      "programType": "Physical",
      "imageUrl": null,
      "status": "Published"
    }
  ],
  "message": "Programs retrieved",
  "meta": {
    "total": 1,
    "page": 1,
    "limit": 20
  }
}
```

`GET /api/public/programs?when=past&page=1&limit=20` (a cancelled past row is allowed):

```json
{
  "success": true,
  "data": [
    {
      "id": "<cancelled-event-uuid>",
      "title": "Cancelled Past Program",
      "startTime": "2026-11-20T10:00:00.000Z",
      "location": null,
      "description": null,
      "guestMinister": null,
      "programType": "Physical",
      "imageUrl": null,
      "status": "Cancelled"
    }
  ],
  "message": "Programs retrieved",
  "meta": {
    "total": 1,
    "page": 1,
    "limit": 20
  }
}
```

`GET /api/public/announcements?page=1&limit=20`:

```json
{
  "success": true,
  "data": [
    {
      "id": "<announcement-uuid>",
      "title": "Public notice",
      "message": "A public announcement.",
      "category": "General",
      "priority": "Normal",
      "expiresAt": null,
      "publishedAt": "2026-11-29T07:00:00.000Z",
      "imageUrl": null
    }
  ],
  "message": "Announcements retrieved",
  "meta": {
    "total": 1,
    "page": 1,
    "limit": 20
  }
}
```

The public announcement query requires all of the following:

1. `isPublic` is true.
2. Status is `Published`, or `Scheduled` with its publication time reached.
3. Publication time is null or not in the future.
4. Expiry is null or in the future.
5. `gender`, `subgroups`, and `levels` are all empty.

Thus only explicitly public, unrestricted, currently publishable and unexpired announcements are returned. The existing integration test verifies that a targeted record with `isPublic: true`, a non-public record, a future scheduled record, and an expired record do not appear in public list results; it also checks public detail for scheduled/expired records.

### Browser access and request limit

Public routes require no session cookie or authentication. Browser cross-origin access is enabled for the configured `FRONTEND_URL` and the explicitly listed localhost origins in [app.ts](../src/app.ts). A browser at another origin will be blocked by CORS; configure the correct frontend origin before deployment. No credentials are needed for these public GET requests.

The public router applies a limit of 120 requests per 60 seconds per `req.ip`, with standard rate-limit headers. The Express app trusts one proxy hop. This is per observed client IP, not per person; users sharing a NAT/public IP share the same bucket.

## 6. Verification evidence

The evidence below comes from current source/tests and the existing test-branch report. Integration suites were not rerun during this documentation review because they write to the configured PostgreSQL database and this review did not independently verify the configured target.

| Requirement | Evidence available | Status |
|---|---|---|
| `isPublic` schema/migration | Drizzle schema plus migration `0038`; R4 report records test-branch `information_schema` verification as boolean, not null, default false | Implemented; test-branch verified |
| `isPublic` create/edit persistence | Validation, service mapping, repository insert/update and response mapper | Implemented by code path; no dedicated boolean round-trip test identified |
| Targeted + public write rejection | Current validation has no cross-field refinement | **Not implemented** |
| Targeted announcements excluded publicly | Public query predicates plus `publicEndpoints.test.ts`; R4 report records 3 public endpoint tests passing | Implemented; test-branch verified |
| Registration minimum | `auth.validation.ts`; Auth test checks 7-character rejection and 8-character acceptance; R4 report records 11 Auth tests passing | Implemented; test-branch verified |
| Internal event request/response contract | Strict event schema/service mapping and `events.test.ts`; R4 report records 12 event tests passing | Implemented; test-branch verified |
| Public response/filter behavior | `publicEndpoints.test.ts`; R4 report records 3 tests passing, including public list/detail filters and exact response keys | Implemented; test-branch verified |
| Browser access and per-IP limit | Public routes have no auth middleware; app CORS allowlist and router rate limiter inspected | Implemented in code; production origin/deployment not verified |

The test results above are recorded in the existing R4 report and are not represented as tests rerun for this review. No live production request/response was captured.

## 7. Migration and deployment state

For the Workstream A CMS/public announcement change, the repository migration plan specifies migration `0037` followed by `0038`; `0038` adds `announcements.is_public` with default false. See [CMS production migration plan](./CMS_PRODUCTION_MIGRATION_PLAN.md). The R4 report says these checks were performed on a test branch, not production.

The current repository also contains migrations `0039` and `0040` for reminder/push features, and the previous implementation report records that production migration/deployment was not performed. If deploying the entire current backend, first compare the production Drizzle migration journal with the repository journal, then apply every missing migration in order in an authorized deployment process. Do not blindly replay a migration or run only `0038` without confirming prior migration state.

No migration or deployment was performed for this review. Production deployment status remains unconfirmed; the existing report states that production was not modified. The repository has an operator migration plan, not evidence that the planned production changes have been applied.

## Readiness conclusion

**Public read integration can proceed against a test deployment** once its base URL and allowed frontend origin are confirmed. The public endpoints are unauthenticated, their program/announcement response contracts are covered by recorded test-branch checks, and restricted announcements are filtered from public output.

**The full checklist is not unconditionally ready for sign-off** if the required rule is that the backend must reject `isPublic: true` for targeted announcements. That write-side rule is currently absent; direct authenticated requests can persist the combination. Public read filtering mitigates disclosure but does not enforce the requested persistence invariant. Production deployment and migration state must also be verified separately before describing the backend as deployed.
