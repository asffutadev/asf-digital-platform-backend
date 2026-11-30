# Service Reminder and Web Push Implementation Report

## Status

Backend implementation and focused verification are complete in this repository. No frontend files were modified. The backend is ready for frontend integration; production migration/deployment and real-provider delivery remain out of scope.

## Baseline

- Repository: `SmashRex/asf-digital-platform-backend`
- Runtime: Node.js v24.14.0
- Package manager: npm 11.9.0
- Existing worktree changes were preserved.
- Existing scheduler replaced; no existing frontend source was modified.

## Implemented behavior

### Recurring schedule

The recurring schedule is centralized in [recurringServices.config.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/config/recurringServices.config.ts):

- Sunday Service: Sunday 08:00 Africa/Lagos
- Tuesday Service: Tuesday 18:00 Africa/Lagos
- Thursday Service: Thursday 18:00 Africa/Lagos

Timezone calculations use Luxon and `Africa/Lagos` explicitly. The implementation does not use fixed UTC-offset arithmetic or process-local `getHours`/`setHours` scheduling.

### Reminder offsets

- Regular services: 30, 10, 5, and 0 minutes
- Special events: 50, 40, 30, and 0 minutes

Offset lists and the timezone are in [lagosTime.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/utils/lagosTime.ts).

### Durable reminder queue

The Drizzle schema is in [reminderRecords.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/db/schema/reminderRecords.ts).

It persists:

- source type and source ID
- occurrence identity
- scheduled start and due instant
- offset
- status
- attempt count
- last error text
- claimed, sent, skipped, created, and updated timestamps

A unique index protects `(source_type, source_id, occurrence_id, offset_minutes)` from duplicates.

Migration: [0039_public_brother_voodoo.sql](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/db/migrations/0039_public_brother_voodoo.sql)

Migration [0040_big_may_parker.sql](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/db/migrations/0040_big_may_parker.sql) adds the nullable announcement-to-reminder reference and unique index used for idempotency.

Both migrations are additive. Migration 0039 creates the reminder and subscription tables, their checks, foreign key, unique identity/endpoint constraints, and lookup indexes; migration 0040 adds one nullable column, a foreign key using `ON DELETE SET NULL`, and a unique index. No existing records are rewritten or removed, and existing tables/constraints are not dropped or recreated. The final Drizzle schemas and snapshots `0039_snapshot.json`/`0040_snapshot.json` include the same columns, constraints, and indexes. The unique nullable announcement reference permits existing announcements to retain `NULL`.

### Service generation and recovery

[reminder.service.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/modules/reminders/reminder.service.ts):

- materializes 14 days of recurring and eligible event reminders by default
- reconciles at startup and every worker cadence
- uses `FOR UPDATE SKIP LOCKED` to atomically claim one due reminder
- recovers a processing claim after a one-minute lease (capped by the configured recovery window), so a crash immediately after claiming is recoverable well before the five-minute late-delivery cutoff
- uses a five-minute recovery window
- skips pending/failed reminders more than five minutes late
- leaves future reminders pending
- bounds delivery attempts to three

`REMINDER_WORKER_INTERVAL_SECONDS` controls the cron cadence: values 1–59 run every N seconds; 60 runs once per minute. The worker also runs once immediately at startup. Cron is explicitly zoned to Africa/Lagos. The default is 60 seconds.

### Events

The reconciliation queries existing `events` rows with status `Active` and materializes the 50/40/30/0 offsets.

Cancelled or Draft events do not remain eligible. Rescheduling, cancellation, and event deletion mark obsolete unsent pending/processing/failed reminders as `skipped`, with a reason; no reminder records are deleted. Sent history is preserved. The worker revalidates the source and claim status before creating an announcement or delivering push, so a reminder already invalidated by reconciliation is not dispatched.

### Existing announcement fallback

Due reminder processing creates an urgent database announcement before push delivery. The announcement stores the reminder ID and has a unique index on that nullable reference. If push delivery fails and the reminder is retried, the insert uses conflict handling and returns the existing announcement rather than creating a duplicate. This preserves the in-app notification channel; it does not claim to be browser push delivery.

## Browser push subscriptions

The subscription schema is [pushSubscriptions.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/db/schema/pushSubscriptions.ts).

It stores:

- authenticated user ID
- endpoint
- `p256dh`
- `auth`
- active/disabled/invalid status
- optional device label
- successful delivery and timestamps

Endpoint uniqueness is enforced by PostgreSQL. Re-registration updates/reactivates the same endpoint. `onDelete: cascade` removes subscriptions when a user is deleted.

### Push routes

The implemented routes are mounted at `/api/push-subscriptions`:

| Method | Route | Authentication | Purpose |
|---|---|---|---|
| `GET` | `/api/push-subscriptions/vapid-public-key` | No | Returns public VAPID key |
| `PUT` | `/api/push-subscriptions` | Yes | Register/update/reactivate |
| `GET` | `/api/push-subscriptions` | Yes | List current user's subscriptions |
| `DELETE` | `/api/push-subscriptions` | Yes | Disable current user's subscription(s) |

The public key route returns `503 VAPID_NOT_CONFIGURED` when VAPID is not configured.

### Registration payload

```json
{
  "endpoint": "https://push.example.invalid/subscription",
  "keys": {
    "p256dh": "subscription-public-key",
    "auth": "subscription-auth-secret"
  },
  "deviceLabel": "Optional non-sensitive browser label"
}
```

The authenticated user comes from `req.user.id`; no client user ID is accepted.

DELETE payload:

```json
{
  "endpoint": "https://push.example.invalid/subscription"
}
```

If `endpoint` is omitted, all subscriptions belonging to the authenticated user are disabled.

### Push payload

The delivery adapter sends:

- title: `Church Service` or `Church Programme`
- body: minutes before or "started"
- icon: `/icons/icon-192.png`
- badge: `/icons/icon-192.png`
- tag: source, source ID, occurrence, and offset
- TTL: 300 seconds
- destination URL:
  - `/events/<event-id>` for special events
  - `/events/schedule` for regular services

HTTP 404/410 subscriptions are deactivated. Transient failures set reminder state to `failed`, record a sanitized error, and use bounded retries.

## Environment variables

Added to [env.config.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/config/env.config.ts) and [.env.example](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/.env.example):

- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT`
- `REMINDER_HORIZON_DAYS=14`
- `REMINDER_RECOVERY_WINDOW_MINUTES=5`
- `REMINDER_WORKER_INTERVAL_SECONDS=60`

Generate keys locally:

```powershell
npx web-push generate-vapid-keys
```

Do not commit or log private keys.

## Actual verification

### Focused reminder and push tests

Command:

```powershell
npx vitest run tests/reminderScheduler.test.ts tests/reminderWorker.test.ts tests/announcementReminderIdempotency.test.ts tests/pushSubscriptionCsrf.test.ts tests/pushSubscriptionService.test.ts tests/pushDelivery.test.ts
```

Actual output:

- 6 test files passed
- 19 tests passed
- 0 tests failed

Coverage includes schedule names/times and worker interval mapping; the five-minute recovery boundary; an immediate post-claim crash and recovery; concurrent claims; cancelled, rescheduled, and deleted event reconciliation; sent-history preservation; suppressing dispatch after a claim becomes obsolete; duplicate announcement prevention after failed push; CSRF origin validation; endpoint ownership and one/all subscription disable behavior; and permanent/transient push failures.

Vitest displayed a future Vite config-loader warning for `vitest.config.ts`; it did not affect the results.

### Backend build

Command:

```powershell
npm run build
```

Actual output:

- esbuild completed
- output: `dist\server.cjs`
- no build failure

### Typecheck

```powershell
npx tsc --noEmit
```

Actual output: passed with no diagnostics.

### Lint

`npm run` lists no lint script, and no ESLint configuration is present in the repository. No lint command was available to run.

## Modified and created files

- `src/config/recurringServices.config.ts`
- `src/config/env.config.ts`
- `src/utils/lagosTime.ts`
- `src/db/schema/reminderRecords.ts`
- `src/db/schema/pushSubscriptions.ts`
- `src/db/schema/index.ts`
- `src/db/migrations/0039_public_brother_voodoo.sql`
- `src/modules/reminders/reminder.service.ts`
- `src/modules/reminders/push.service.ts`
- `src/modules/reminders/pushSubscriptions.validation.ts`
- `src/modules/reminders/pushSubscriptions.service.ts`
- `src/modules/reminders/pushSubscriptions.controller.ts`
- `src/modules/reminders/pushSubscriptions.routes.ts`
- `src/jobs/announcementScheduler.ts`
- `src/app.ts`
- `tests/reminderScheduler.test.ts`
- `.env.example`
- `docs/frontend-web-push-handoff.md`
- `docs/service-reminder-implementation-report.md`

Package dependencies:

- `luxon`
- `web-push`
- `@types/luxon`
- `@types/web-push`

## Audience limitation

The existing platform has no notification-preference or notification-audience model. The implementation sends Web Push only to authenticated users who opt in by registering an active push subscription. It does not broadcast to every registered account. No regular-event or special-event recipient targeting exists beyond opted-in subscriptions.

## Remaining limitations

- No real database integration test was run against PostgreSQL.
- The new additive migrations were reviewed against the final Drizzle schema and snapshots, but were not applied to any database.
- No real Web Push was sent.
- Browser push display cannot be proven by provider acceptance.
- Frontend permission/subscription implementation remains separate and is documented for the frontend developer.
- Production migration/deployment was not performed.

## Frontend integration readiness

**Ready for frontend integration.** The documented subscription routes, request/response shapes, cookie credentials, CSRF origin requirement, ownership-conflict behavior, and single-browser versus all-browser opt-out match the backend implementation. The frontend repository was not modified. PostgreSQL integration, real browser delivery, production migration, and deployment still require their own authorized environment and validation.

## Migration and deployment

Before deployment:

1. Configure VAPID environment variables.
2. Run `npm run db:migrate` in a migration-authorized environment.
3. Restart the Render service.
4. Confirm `/health` and logs.
5. Verify rows in `reminder_records`, `push_subscriptions`, and `announcements`.

No production migration or deployment was performed.

Rollback:

1. Stop scheduling by restoring the previous deployment or removing worker startup.
2. Leave the additive tables in place unless database rollback is specifically authorized.
3. Remove VAPID environment variables to disable push.
