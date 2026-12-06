# Public Events API Implementation Report

Date: 2026-12-03

## Outcome

The backend now exposes dedicated anonymous public event endpoints. Existing authenticated event-management endpoints remain available under `/api/events`.

## Files changed

- `src/db/schema/events.ts` - added `isPublic` and `isFeatured` event fields.
- `src/db/migrations/0042_public_event_visibility.sql` - database migration for public visibility and featured controls.
- `src/db/migrations/0043_event_audience_public_visibility.sql` - database migration for explicit event audience restrictions.
- `src/modules/events/events.validation.ts` - accepts optional `isPublic` and `isFeatured` management fields.
- `src/modules/events/events.service.ts` - preserves public/featured settings and includes them in authenticated program responses.
- `src/modules/public/public.repository.ts` - applies server-side public visibility filtering and public response mapping.
- `src/modules/public/public.controller.ts` - validates public event list parameters and serves public event responses.
- `src/modules/public/public.routes.ts` - exposes `/events` and `/events/featured`.
- `tests/publicEndpoints.test.ts` - added public visibility, featured, administrative, and unapproved coverage.

## Database migration

Run:

```bash
npm run db:migrate
```

The migration adds:

- `events.is_public`, default `false`, non-null
- `events.is_featured`, default `false`, non-null
- `events.audience`, unrestricted default JSON object, non-null

Existing events default to not publicly visible. Publicity staff must explicitly approve public display and may separately mark an approved event as featured.

## Public visibility logic

An event is eligible for public endpoints only when all of these are true:

- status is `Active`
- `isPublic` is `true`
- category is not `Administrative`
- `audience.memberOnly` is not `true`
- `audience.executiveOnly` is not `true`
- `audience.restricted` is not `true`
- gender, subgroup, and level audience arrays are empty
- the event is not cancelled

Cancelled events are excluded from upcoming and past public results. Draft and unapproved events are excluded. Member-only, executive-only, subgroup-restricted, gender-restricted, level-restricted, and otherwise restricted audience settings cannot be public even if `isPublic=true`. The public query never uses client-supplied user or audience data and returns a server-controlled allowlist of fields.

The featured endpoint requires the same eligibility rules plus `isFeatured=true` and an upcoming `startTime`.

## Public programme type

The public `programType` field is mapped from the internal event `category` field. It is not mapped from `mode`, which represents the delivery format. Its intended values are the event category/programme type values supported by the event schema:

- `Bible Study`
- `Prayer`
- `Worship`
- `Outreach`
- `Fellowship`
- `Special Program`

The `Active` internal database status is intentionally mapped to public `Published`. A public `Cancelled` status is never emitted because cancelled events are excluded.

## Endpoint contract

### List public events

```http
GET /api/public/events?filter=upcoming&page=1&limit=20
GET /api/public/events?filter=past&page=1&limit=20
GET /api/public/events?filter=all&page=1&limit=20
```

- `filter`: `upcoming`, `past`, or `all`; defaults to `upcoming`
- `page`: positive integer; defaults to `1`
- `limit`: integer from `1` to `50`; defaults to `20`
- upcoming order: start time ascending
- past order: start time descending
- all order: start time ascending

Successful list response:

```json
{
  "success": true,
  "data": {
    "events": [
      {
        "id": "event-123",
        "title": "Sunday Worship Service",
        "startTime": "2026-12-06T08:00:00.000Z",
        "location": "ASF Glory Tabernacle",
        "description": "Join us for worship and fellowship.",
        "guestMinister": null,
        "programType": "Worship",
        "imageUrl": null,
        "status": "Published"
      }
    ]
  },
  "message": "Operation completed successfully",
  "meta": {
    "total": 1,
    "page": 1,
    "limit": 20
  }
}
```

When no eligible event exists:

```json
{
  "success": true,
  "data": {
    "events": []
  },
  "message": "Operation completed successfully",
  "meta": {
    "total": 0,
    "page": 1,
    "limit": 20
  }
}
```

### Featured public event

```http
GET /api/public/events/featured
```

Returns the earliest eligible featured upcoming event using the same public event fields. If none exists, it returns `data: null` with HTTP 200.

## Compatibility routes

The existing routes remain:

- `GET /api/public/programs`
- `GET /api/public/programs/:id`

They now also require explicit public approval and no longer expose cancelled or administrative events. Query compatibility remains `when=upcoming|past`.

## Authentication and preservation

- Public event routes require no authentication.
- Public routes are covered by the existing public rate limiter and global rate limiting.
- Authenticated `/api/events`, `/api/events/featured`, create, update, publish, cancel, and delete behavior remains separate.
- Public visibility is independent of authenticated event management permissions.

## Verification

### Build

- `npm run build`: **PASSED**.

### Database migration

- Migration `0042_public_event_visibility.sql`: generated successfully.
- Migration `0043_event_audience_public_visibility.sql`: generated successfully.
- Migration execution against local test PostgreSQL: **BLOCKED**.
- Evidence: PostgreSQL returned `28P01 password authentication failed for user "postgres"` for the configured `.env.test` credentials.
- No migration-execution success is reported.

### Targeted tests

Command:

```bash
npm test -- --run tests/publicEndpoints.test.ts tests/events.test.ts
```

Result: **BLOCKED**, not passing.

- Both suites reached setup but failed authentication before test bodies ran.
- `publicEndpoints.test.ts` setup could not create its test user.
- `events.test.ts` setup could not create its test user.
- All dependent assertions were skipped or failed because setup data was unavailable.
- The test coverage was expanded in `tests/publicEndpoints.test.ts` for approved, unapproved, member-only, executive-only, subgroup-restricted, administrative, cancelled, draft, featured, and past cases.

### Authenticated management endpoints

The authenticated routes and authorization middleware are unchanged:

- `GET /api/events`
- `GET /api/events/featured`
- `GET /api/events/:id`
- `POST /api/events`
- `PUT /api/events/:id`
- `PATCH /api/events/:id/publish`
- `PATCH /api/events/:id/cancel`
- `DELETE /api/events/:id`

Authenticated management behavior could not be execution-tested because the test database credential failed. No authenticated route was removed or weakened.

### Mailer security

- Production mailer selection: **PASSED by code review**. `NODE_ENV=production` selects `ResendMailerAdapter`; the console adapter is not selected.
- Missing key startup validation: **PASSED by code review**. Production environment parsing requires `MAILER_API_KEY`.
- Runtime missing-key guard: **PASSED by code review**. `ResendMailerAdapter` throws if the key is absent.
- Magic-link console logging: **PASSED by code review**. The console adapter logs recipient, name, purpose, and a redaction message, but never `magicLinkUrl`.
- Live email delivery: **NOT VERIFIED** because no production mail credential or deployed environment was available.

### Live Render verification

**NOT COMPLETED**. This environment does not contain the Render service credentials or deployed service URL. Therefore no live endpoint URL, live HTTP status, deployed migration result, or live restricted-event evidence can be claimed.

Anonymous endpoint shapes prepared for post-authorization verification:

- `GET /api/public/events?filter=upcoming&page=1&limit=20`
- `GET /api/public/events?filter=past&page=1&limit=20`
- `GET /api/public/events?filter=all&page=1&limit=20`
- `GET /api/public/events/featured`

Before deployment, run the migration and targeted tests with working test database credentials:

```bash
npm run db:migrate
npm test -- --run tests/publicEndpoints.test.ts tests/events.test.ts
```

Then verify with anonymous HTTP requests and a browser navigation decision from the frontend team.

## Security findings

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟠 HIGH | src/modules/public/public.repository.ts | 9-33 | Public program query did not require explicit public visibility and could expose administrative/internal events | 9/10 |
| 2 | 🟠 HIGH | src/adapters/mailer/index.ts; src/adapters/mailer/consoleMailerAdapter.ts | 4-6; 5-10 | Production could select the console mailer and log usable magic-link bearer tokens | 10/10 |

Both findings are addressed:

- Public event queries now require explicit `isPublic` approval, active status, and non-administrative category.
- Development/test use the console adapter with redacted links. Production uses a Resend HTTP mail adapter and requires `MAILER_API_KEY`.
