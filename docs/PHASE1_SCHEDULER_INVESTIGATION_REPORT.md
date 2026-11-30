# Phase 1: Service Reminder Scheduler Investigation

## Status

Phase 1 only. No application code, database schema, migration, dependency, or configuration was modified.

## A. Existing behavior

The existing scheduler creates **database announcements** only. It does not send an external notification.

### Execution path

1. [server.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/server.ts:10) calls `startAnnouncementScheduler()` after the HTTP server starts.
2. [announcementScheduler.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/jobs/announcementScheduler.ts:44) registers `cron.schedule("* * * * *", async () => ...)`, so it executes every minute.
3. [announcementScheduler.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/jobs/announcementScheduler.ts:46) records the last run in process memory and obtains `new Date()`.
4. For each configured service, [announcementScheduler.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/jobs/announcementScheduler.ts:6) compares server-local day and clock values with a calculated target.
5. If either of two checks matches, [announcementScheduler.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/jobs/announcementScheduler.ts:21) calls `createAnnouncement()`.
6. [announcements.service.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/modules/announcements/announcements.service.ts:44) creates an urgent announcement as `status: "Published"` and records `publishedAt: new Date()`.
7. [announcements.repository.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/modules/announcements/announcements.repository.ts:49) inserts the announcement row in PostgreSQL.

The scheduled title variants are:

- 30 minutes before: `<service name> — Starting Soon`
- At start: `<service name> — Started`

The announcement is not a push notification. It is a published row in the `announcements` table, exposed by the application’s announcement APIs.

### Channel classification

| Channel | Status in current code |
|---|---|
| Database announcement | **Implemented** |
| In-app notification | Announcement records are queryable/displayable through the announcements module, but this is not a durable per-user notification system |
| Browser notification | Not implemented |
| Actual phone push | Not implemented |
| Firebase/FCM | No dependency or implementation found |
| Web Push | No subscription, service worker, or Web Push implementation found |
| Email | No real reminder email; the mail adapter is console-only |
| SMS | Not implemented |
| WhatsApp | Not implemented |

Email context: [env.config.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/config/env.config.ts:13) declares optional mail configuration, but [index.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/adapters/mailer/index.ts:6) explicitly installs `ConsoleMailerAdapter`. [consoleMailerAdapter.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/adapters/mailer/consoleMailerAdapter.ts:4) only writes magic-link information to server logs.

The `users` table stores an ordinary `phone_number` profile field ([users.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/db/schema/users.ts:13)); it is not device registration or push-token storage.

## B. Timezone behavior

### node-cron

- [announcementScheduler.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/jobs/announcementScheduler.ts:45) schedules `* * * * *` with no `timezone` option.
- node-cron therefore evaluates according to the Node process/system timezone. It is not explicitly set to `Africa/Lagos`.
- The cron expression runs every minute, not at a configured Lagos wall clock.

### JavaScript and server time

- [announcementScheduler.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/jobs/announcementScheduler.ts:46) uses `new Date()`.
- [announcementScheduler.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/jobs/announcementScheduler.ts:7) uses `setHours()`, `setMinutes()`, `getHours()`, `getMinutes()`, and `getDay()`.
- Those methods use the server process local timezone. On Render, that is expected to be UTC.
- There is no Africa/Lagos timezone library or timezone conversion in the project dependencies. `luxon`, `date-fns-tz`, and Temporal timezone support were not found in `package-lock.json`.

### PostgreSQL timestamps

- The event table uses `start_time timestamp with time zone` ([0016 migration](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/db/migrations/0016_serious_maria_hill.sql:1)).
- The event Drizzle schema declares `startTime` as `timestamp(..., { withTimezone: true })` ([events.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/db/schema/events.ts:14)).
- Announcement timestamps are likewise `timestamp with time zone` ([announcements.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/db/schema/announcements.ts:21)).
- PostgreSQL therefore represents the actual event instant with a timezone-aware type, but application code does not establish the intended Lagos wall-clock interpretation.
- Event creation converts an incoming ISO/string value with `new Date(input.startTime)` ([events.service.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/modules/events/events.service.ts:21)). The stored instant is therefore only as reliable as the offset or ISO semantics supplied by the caller.

### Recurring service storage

Recurring services are centralized in [recurringServices.config.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/config/recurringServices.config.ts:1), but they are currently static TypeScript configuration:

- Sunday: 07:00
- Tuesday: 17:00
- Thursday: 17:00

This differs from the proposed schedule:

- Sunday: 08:00
- Tuesday: 18:00
- Thursday: 18:00

There is no database-managed service-schedule table or administrative schedule API.

## C. Why the reminders are at the wrong time

The precise implementation has two timezone risks:

1. **Server-local wall-clock calculations are used.**
   `isSameDayAndTime()` resets and modifies a `Date` with local `setHours()`/`setMinutes()` ([announcementScheduler.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/jobs/announcementScheduler.ts:7)), then compares with local `getDay()`, `getHours()`, and `getMinutes()` ([announcementScheduler.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/jobs/announcementScheduler.ts:14)). On a UTC Render server, values such as `17:00` are interpreted and compared as UTC, not Lagos.

2. **The static values encode an assumed UTC/Lagos convention without naming it.**
   The existing values of 07:00 Sunday and 17:00 Tuesday/Thursday may have been chosen to correspond to 08:00 and 18:00 Lagos, but [recurringServices.config.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/config/recurringServices.config.ts:1) does not specify Lagos and the execution code does not convert them. The code would be fragile and wrong if the server timezone or schedule interpretation changes.

It is not yet possible to attribute the observed 12:00 AM behavior only from repository evidence. The code can currently produce incorrect service times whenever the UTC and Lagos wall clocks differ, and it can also create duplicates. It does not contain any UTC/Lagos library or a 12:00 AM-specific calculation. The report therefore does **not** assume that 12:00 AM is a timezone-conversion bug without runtime evidence.

The wrong-time behavior also differs from the requirement because the system:

- creates only a 30-minute reminder and a start reminder;
- does not create 10-minute or 5-minute reminders;
- does not cover special events;
- has no persisted due-time, claim, status, or sent record;
- has no missed-reminder recovery.

## D. Architectural risks

### Confirmed risks

1. **No duplicate prevention.**
   Every matching cron tick calls `createAnnouncement()`. [announcementScheduler.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/jobs/announcementScheduler.ts:45) has no database-level or application-level reminder identity.

2. **Multiple instances are unsafe.**
   Each process calling `startAnnouncementScheduler()` will register its own cron. The system has no database lock or atomic claim.

3. **In-memory scheduler state only.**
   `lastSchedulerRunAt` ([announcementScheduler.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/jobs/announcementScheduler.ts:20)) is process memory. [system.controller.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/modules/system/system.controller.ts:95) uses it for health reporting, so it loses state at restart and cannot prove reminder health.

4. **No restart recovery.**
   If the process is down at a due minute, no persisted reminder is read and no missed reminder is created or sent.

5. **No overlap protection.**
   The cron callback has no `isRunning` guard or database lock. Slow work or overlapping workers may execute concurrently.

6. **Missing error handling at the scheduler boundary.**
   The cron callback is async and calls `postAnnouncement()` without a surrounding try/catch or retry policy. `postAnnouncement()` calls database creation, and a failure is not durably recorded.

7. **No event integration.**
   The scheduler iterates only the static recurring-services array. It does not inspect the `events` table.

8. **Schedule changes do not update reminder state.**
   Static configuration changes require redeployment. There is no database persistence, rescheduling, cancellation, or obsolete-reminder invalidation.

9. **Event lifecycle risk.**
   Events support Draft, Active/Published, and Cancelled states ([events.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/db/schema/events.ts:12)). There is no “unpublish” transition: only Draft can be published and only Published/Active can be cancelled ([events.service.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/modules/events/events.service.ts:83)). Rescheduling via `startTime` is available for all non-cancelled events ([events.service.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-backend/src/modules/events/events.service.ts:45)).

10. **No regular-service occurrence identity.**
    The static service object has a name and weekday, but no stable service ID or per-occurrence identity.

## E. Notification infrastructure

No notification delivery infrastructure was found. Specifically:

- No Firebase Admin SDK dependency or Firebase configuration.
- No FCM device-token table or registration endpoint.
- No Web Push package or subscription table.
- No service worker or PWA manifest implementation.
- No SMS/WhatsApp adapter.
- No real email provider; only a console mailer.
- Only a profile `phone_number` field exists, with no consent or device capability.

The existing mailer environment variables do not constitute an active mail provider.

## Smallest safe implementation strategy

The smallest appropriate next implementation should:

1. Add timezone-aware Lagos wall-clock calculations using an existing or newly approved timezone library.
2. Introduce an injectable clock.
3. Replace the static two-offset cron behavior with:
   - regular service reminders for offsets `30, 10, 5, 0`;
   - special event reminders for offsets `50, 40, 30, 0`.
4. Move recurring schedules to one central source first. Because no database schedule-management capability exists, the smallest maintainable initial approach is a typed central configuration, followed only if approved by a database-backed schedule model that supports enable/disable and multiple occurrences.
5. Add a durable reminder table with unique source/service/event/occurrence/offset identity and delivery lifecycle.
6. Add scheduler generation and PostgreSQL atomic claiming, startup recovery, and periodic recovery.
7. Reuse the existing database-announcement creation path only for in-app/database announcements.
8. Do not add FCM, Web Push, SMS, WhatsApp, or a phone push SDK until a delivery option is approved.

## Investigation conclusion

The current implementation is a minute-level node-cron job that creates urgent database announcements in local server time. It has no timezone-aware Lagos scheduling, no reminder persistence, no duplicate prevention, no event reminders, no restart recovery, and no real phone/browser push delivery.

## Phase 2 decision

The recurring schedule is confirmed as:

| Day | Lagos service time | UTC instant |
|---|---:|---:|
| Tuesday | 6:00 PM | 5:00 PM UTC |
| Thursday | 6:00 PM | 5:00 PM UTC |
| Sunday | 8:00 AM | 7:00 AM UTC |

The implementation must use `Africa/Lagos` by name and must not rely on server-local timezone behavior or fixed-offset arithmetic.

## Web Push/PWA implementation direction

The requested notification direction has been approved:

- Standard Browser Push API / Notifications API
- PWA service worker
- VAPID authentication
- `web-push` delivery on the backend
- PostgreSQL push-subscription storage
- Authenticated, per-user, multiple-device subscription management
- In-app/database announcements remain as fallback

No Firebase/FCM integration is proposed.

## Frontend investigation findings

The frontend repository is available at [asf-frontend](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend).

- [main.tsx](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/src/main.tsx:11) registers `/sw.js` in production.
- [sw.js](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/public/sw.js:1) already exists and provides an app-shell cache.
- [manifest.json](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/public/manifest.json:1) already exists and defines installable PWA metadata.
- [index.html](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/index.html:18) declares PWA, theme, and Apple touch metadata.
- [App.tsx](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/src/App.tsx:633) has an existing `/notifications` route.
- [Notifications.tsx](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/src/screens/Notifications.tsx:1) is a UI notification center, but currently receives local/mock notification state.
- [reminders.service.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/src/services/reminders/reminders.service.ts:12) currently stores event reminder IDs in local storage and contains placeholder backend endpoints.
- The frontend API client uses cookie-based authenticated requests ([client.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/src/services/api/client.ts:11)).

The frontend already has the PWA shell and install manifest, but does not yet implement:

- Notification permission UX
- Push subscription creation/update/removal
- VAPID public-key retrieval or subscription storage
- `push` and `notificationclick` service-worker handlers
- Subscription status displayed in the notification screen
- iOS/PWA install guidance

The existing service worker can be extended surgically; no PWA framework or paid PWA service is required.

## Proposed implementation plan

### Backend

1. Add a timezone-aware implementation and injectable clock.
   - Use an existing timezone library, preferably `Luxon`, if approved after a dependency compatibility check.
   - Add central Lagos timezone and reminder-offset configuration.
   - Refactor recurring service matching to use wall-clock Lagos values and durable occurrence identities.

2. Add database reminder state.
   - Add Drizzle schema for durable reminder records.
   - Add a migration and SQL-equivalent verified against the migration conventions.
   - Use database uniqueness for source, source ID, occurrence, start instant, and offset.
   - Use pending/processing/sent/failed/skipped lifecycle states.

3. Add PostgreSQL push subscription state.
   - Store user ID, endpoint, `p256dh`, `auth`, status, timestamps, and last successful delivery.
   - Enforce endpoint and/or subscription uniqueness.
   - Provide authenticated register/update/remove endpoints that use the existing session/cookie conventions.

4. Split scheduling and delivery.
   - Scheduler generates/claims persisted reminder records.
   - Delivery worker reads active subscriptions for recipients.
   - `web-push` sends payloads and records provider acceptance/failure.
   - Invalidate status 410/404 subscriptions and deactivate other provider-invalid subscriptions.

5. Add startup and periodic recovery.
   - Recover pending due reminders within a configurable five-minute window.
   - Skip future and expired reminders.
   - Claim atomically with `FOR UPDATE SKIP LOCKED` or an equivalent PostgreSQL-backed operation.

6. Cover regular and special reminders.
   - Regular: 30, 10, 5, 0 minutes.
   - Special events: 50, 40, 30, 0 minutes.
   - Read only published, non-cancelled events.
   - Rescheduled/cancelled/unpublished events invalidate stale work where appropriate.

### Frontend

1. Extend the existing notification screen with an explicit enable/disable control.
   - Permission requested only from a button.
   - Handle granted, denied, dismissed, unsupported, and uninstalled-PWA states.
   - Add iOS/iPadOS Home Screen installation guidance when relevant.

2. Add subscription management to the existing API client/reminder service.
   - Retrieve the public VAPID key.
   - Create or update the PushSubscription.
   - Send endpoint and keys to authenticated backend endpoints.
   - Remove or deactivate subscriptions on user opt-out.

3. Extend [sw.js](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/public/sw.js:1).
   - Add `push` parsing and notification display.
   - Add `notificationclick` handling.
   - Open `/notifications`, `/events`, or a relevant existing route according to payload.
   - Use stable reminder tags to reduce duplicate visual notifications.

### Tests

Use the existing Vitest setup in both repositories. Backend test coverage will include timezone calculations, fake-clock eligibility, recovery boundaries, repeated and concurrent claiming, event lifecycle changes, subscription lifecycle, and mocked Web Push delivery. Frontend tests will cover permission/subscription UX and service-worker payload/click behavior.

## Migration and deployment considerations

- Drizzle migrations remain additive and follow `src/db/migrations`.
- A database migration must run before relying on reminder/subscription fields.
- New environment variables are expected for public/private VAPID values and will be documented before implementation.
- Private VAPID keys will remain server-side and out of source control.
- Render will require HTTPS, backend restart after environment configuration, and migration execution before scheduler startup.
- Deployment and rollback instructions will be based on actual migration/build output rather than assumptions.

## Approval gate

Implementation should stop before code changes until the implementation plan above is approved. The first implementation step should be timezone-safe scheduling and a fake-clock test, then the durable reminder migration, followed by event/reminder generation, recovery, subscriptions/Web Push, and frontend PWA integration.

## Frontend handoff for the frontend developer

The frontend is a separate repository/folder: [asf-frontend](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend). This backend report does not change or remove frontend files.

### Existing frontend capabilities

The frontend already has:

- A production service worker at [sw.js](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/public/sw.js:1).
- A PWA manifest at [manifest.json](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/public/manifest.json:1).
- Apple/PWA metadata in [index.html](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/index.html:18).
- Production-only service-worker registration in [main.tsx](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/src/main.tsx:11).
- An authenticated `/notifications` route in [App.tsx](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/src/App.tsx:633).
- Existing `/events`, `/events/schedule`, `/events/:eventId`, `/announcements`, and `/announcements/:announcementId` routes in [App.tsx](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/src/App.tsx:883).
- Cookie-based API requests through [client.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/src/services/api/client.ts:11).

The frontend does not yet have push handlers or an actual Browser Push subscription.

### Route additions

No new business route is required for the first implementation.

Use these existing routes:

| Notification target | Existing route |
|---|---|
| Notification center/preferences | `/notifications` |
| A specific special program | `/events/:eventId` |
| A specific announcement | `/announcements/:announcementId` |
| General upcoming schedule | `/events/schedule` |

Do not create a route that sends notifications or contains VAPID/private credentials. A notification-management control can be embedded in `/notifications`; no separate `/push-settings` route is necessary.

The notification payload should send a relative `url`, for example:

- `/notifications`
- `/events/<event-id>`
- `/announcements/<announcement-id>`
- `/events/schedule`

### Required frontend fixes

1. Replace the mock/local-only reminder behavior in [reminders.service.ts](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/src/services/reminders/reminders.service.ts:12) with backend-backed subscription/reminder behavior.
   - Local storage may remain as a cache, but it must not be the source of truth.
   - The existing expected endpoints `/events/:id/remind` and `/api/reminders` are not implemented in the inspected backend. They must not be assumed functional until the backend routes are added and verified.

2. Add an explicit Enable Notifications action to [Notifications.tsx](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/src/screens/Notifications.tsx:1).
   - Do not call `Notification.requestPermission()` on page load or mount.
   - Call it only after a user presses the enable button.
   - Add separate states for enabled, denied, dismissed, unsupported, and not-installed PWA.

3. Request the public VAPID key from the backend, then call:
   - `navigator.serviceWorker.ready`
   - `pushManager.subscribe(...)`
   - `PushSubscription.toJSON()`
   - the authenticated backend subscription endpoint

4. Send only the public subscription fields:
   - `endpoint`
   - `keys.p256dh`
   - `keys.auth`
   - an optional device/browser label

5. Never add or display the private VAPID key in frontend code or environment variables.

6. Extend [sw.js](/C:/Users/HP/OneDrive/Documents/Asf%20app/asf-frontend/public/sw.js:1) with:
   - `push` event handling
   - `event.waitUntil(showNotification(...))`
   - `notificationclick` handling
   - `clients.matchAll(...)`/`clients.openWindow(...)`
   - payload validation and a safe `/notifications` fallback URL
   - stable notification tags such as `service:<occurrence>:<offset>` or `event:<id>:<offset>`

7. For iOS/iPadOS:
   - Explain that Web Push requires a supported modern browser and installation to the Home Screen.
   - Hide or disable the enable action when Push/Notification APIs are unavailable.
   - Do not claim that permission is enabled when the device, OS, or browser suppresses delivery.

8. Keep existing in-app announcements.
   - Web Push is an additional delivery channel.
   - `/notifications` must continue to show database-backed announcements if Push is denied or unavailable.

### Proposed frontend API contract

These names are proposed for coordination and are not claimed as existing backend routes:

| Action | Proposed method/route |
|---|---|
| Obtain public VAPID key | `GET /api/push-subscriptions/vapid-public-key` |
| Register or update this browser subscription | `PUT /api/push-subscriptions` |
| Remove this browser subscription | `DELETE /api/push-subscriptions` |
| List the current user's subscriptions | `GET /api/push-subscriptions` |

Each mutation must use existing authenticated HttpOnly cookie behavior (`credentials: "include"`). The frontend must not send a user ID or try to register a subscription for another account.

The existing API client already supports cookie credentials and normal `/api` URL normalization. The `api.config.ts` `VITE_API_BASE_URL` pattern should be reused.

### Proposed subscription payload

```json
{
  "endpoint": "https://push.example.invalid/subscription",
  "keys": {
    "p256dh": "public-subscription-key",
    "auth": "subscription-auth-secret"
  }
}
```

The frontend should treat the values as opaque and send them only over HTTPS.

### Frontend test obligations

The frontend developer should add or update tests for:

- Permission request occurs only on explicit button click.
- Unsupported browser/PWA state is handled gracefully.
- Push subscription registration is authenticated.
- Duplicate subscription is updated rather than duplicated.
- Opt-out removes/deactivates the subscription.
- Denied permission does not attempt registration.
- Push payload opens `/notifications` or the relevant existing event/announcement route.
- Existing `/notifications`, `/events`, and `/announcements` routes remain usable.
- Mocked PushManager/Notification APIs are used; no real push is sent in tests.

## Final handoff instruction

The frontend developer should implement only the PWA notification client pieces described above. Backend route names and payload fields must be confirmed against the backend implementation after the backend implementation phase. No frontend code should be changed by the backend developer in this authorization.
