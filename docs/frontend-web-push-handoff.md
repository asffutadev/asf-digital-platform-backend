# Frontend Web Push/PWA Handoff

This handoff describes the backend contract for the frontend developer. Do not modify the frontend repository as part of backend integration work.

## Backend contract

Base route: `/api/push-subscriptions`

Authenticated routes use the existing HttpOnly `asf_session` cookie. Send browser requests with `credentials: "include"`.

The `PUT` and `DELETE` routes require a trusted `Origin` (or `Referer`) matching the configured frontend origin or the explicitly supported localhost development origins. Browser `fetch` supplies these request headers. Requests with a missing or untrusted origin are rejected with `403 CSRF_ORIGIN_REJECTED`.

## Get the VAPID public key

```http
GET /api/push-subscriptions/vapid-public-key
```

Success response:

```json
{
  "success": true,
  "data": {
    "publicKey": "<base64url-vapid-public-key>"
  },
  "message": "Operation completed successfully"
}
```

If VAPID is not configured, the response is `503`:

```json
{
  "success": false,
  "error": {
    "code": "VAPID_NOT_CONFIGURED",
    "message": "Browser push is not configured"
  }
}
```

The private VAPID key is server-only and must never be requested or exposed.

## Register or refresh one browser subscription

```http
PUT /api/push-subscriptions
Content-Type: application/json
Cookie: asf_session=<session-cookie>
Origin: <configured-frontend-origin>
```

Request:

```json
{
  "endpoint": "https://push.example.invalid/subscription",
  "keys": {
    "p256dh": "subscription-public-key",
    "auth": "subscription-auth-secret"
  },
  "deviceLabel": "Chrome on Windows"
}
```

Success response:

```json
{
  "success": true,
  "data": {
    "id": "7e083aaf-4f2a-4a72-b1b4-9eea05d09d01",
    "status": "active",
    "endpoint": "https://push.example.invalid/subscription"
  },
  "message": "Operation completed successfully"
}
```

Do not send a user ID. The backend associates the subscription with the authenticated user. Re-registering the same endpoint for its current owner refreshes its keys and reactivates it. If the endpoint is already registered to another account, the backend leaves ownership unchanged and returns `409 SUBSCRIPTION_OWNED_BY_ANOTHER_USER`; do not treat this as successful registration.

Ownership-conflict response:

```json
{
  "success": false,
  "error": {
    "code": "SUBSCRIPTION_OWNED_BY_ANOTHER_USER",
    "message": "This browser subscription is already registered to another account",
    "details": null
  }
}
```

## List the authenticated user's subscriptions

```http
GET /api/push-subscriptions
Cookie: asf_session=<session-cookie>
```

Complete example response:

```json
{
  "success": true,
  "data": {
    "subscriptions": [
      {
        "id": "7e083aaf-4f2a-4a72-b1b4-9eea05d09d01",
        "endpoint": "https://push.example.invalid/subscription",
        "status": "active",
        "deviceLabel": "Chrome on Windows",
        "lastSuccessfulDeliveryAt": "2026-11-29T02:15:00.000Z",
        "createdAt": "2026-11-28T15:40:00.000Z",
        "updatedAt": "2026-11-29T02:15:00.000Z"
      },
      {
        "id": "345a0eaa-c6d3-4ad4-a5fc-0f7b4c29f6d2",
        "endpoint": "https://push.example.invalid/another-browser",
        "status": "disabled",
        "deviceLabel": null,
        "lastSuccessfulDeliveryAt": null,
        "createdAt": "2026-11-20T08:30:00.000Z",
        "updatedAt": "2026-11-22T10:00:00.000Z"
      }
    ]
  },
  "message": "Operation completed successfully"
}
```

The list is scoped to the current account and includes disabled/invalid records for device-management UI. Delivery timestamps may be `null`.
When the account has no records, the complete response is:

```json
{
  "success": true,
  "data": {
    "subscriptions": []
  },
  "message": "Operation completed successfully"
}
```

## Disable browser notifications

Both operations disable records; they do not delete them. The backend only changes subscriptions owned by the authenticated user.

### Disable one browser

Include that browser's exact endpoint:

```http
DELETE /api/push-subscriptions
Content-Type: application/json
Cookie: asf_session=<session-cookie>
Origin: <configured-frontend-origin>
```

```json
{
  "endpoint": "https://push.example.invalid/subscription"
}
```

Example response:

```json
{
  "success": true,
  "data": {
    "disabled": 1
  },
  "message": "Operation completed successfully"
}
```

### Disable every browser for this account

Send an empty JSON object (or omit the body):

```http
DELETE /api/push-subscriptions
Content-Type: application/json
Cookie: asf_session=<session-cookie>
Origin: <configured-frontend-origin>
```

```json
{}
```

Example response when two subscriptions were active:

```json
{
  "success": true,
  "data": {
    "disabled": 2
  },
  "message": "Operation completed successfully"
}
```

Only an omitted `endpoint` means disable all. A malformed endpoint or unexpected body field is rejected with `400 INVALID_PUSH_SUBSCRIPTION`; it is not interpreted as a request to disable all.

Both `PUT` and `DELETE` require an `Origin` or `Referer` matching the configured frontend origin or supported local development origins. A missing or untrusted origin returns `403`:

```json
{
  "success": false,
  "error": {
    "code": "CSRF_ORIGIN_REJECTED",
    "message": "Request origin is not allowed",
    "details": null
  }
}
```

## Push payload

The service worker receives JSON with this shape:

```json
{
  "title": "Church Service",
  "body": "Starts in 30 minutes.",
  "icon": "/icons/icon-192.png",
  "badge": "/icons/icon-192.png",
  "tag": "regular_service:sunday-service:2026-11-29T07:00:00Z:30",
  "url": "/events/schedule"
}
```

Special event payload URLs use `/events/<event-id>`. Only existing same-origin relative routes should be used:

- `/notifications`
- `/events`
- `/events/schedule`
- `/events/<event-id>`
- `/announcements`
- `/announcements/<announcement-id>`

## Existing frontend integration points

Reuse:

- `public/sw.js`
- `public/manifest.json`
- `index.html`
- `src/main.tsx`
- `src/screens/Notifications.tsx`
- `src/services/api/client.ts`
- `/notifications`
- `/events`
- `/events/schedule`
- `/events/:eventId`
- `/announcements`
- `/announcements/:announcementId`

Do not register a second service worker or add a parallel manifest.

## Notification permission UX

In `src/screens/Notifications.tsx`:

- Add an explicit `Enable browser notifications` button.
- Call `Notification.requestPermission()` only from that button's click handler.
- Distinguish unsupported, denied, dismissed/default, service-worker unavailable, and granted states.
- Add a disable action. Offer separate controls if the user may disable only this browser or all browsers.
- For iOS/iPadOS, require a supported modern browser and installation to the Home Screen.
- Keep existing in-app announcements visible when push is unavailable or denied.
- Never show push as enabled until subscription registration succeeds.

## Subscription implementation

After permission is explicitly granted:

1. `GET /api/push-subscriptions/vapid-public-key`
2. Await `navigator.serviceWorker.ready`
3. Base64url-decode the public key
4. Call `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`
5. Serialize `PushSubscription.toJSON()`
6. `PUT` endpoint and keys to `/api/push-subscriptions`
7. Cache active UI state only after the backend succeeds

If registration returns `409 SUBSCRIPTION_OWNED_BY_ANOTHER_USER`, do not display success or silently reassign the endpoint.

## Service worker changes

Extend `public/sw.js` only:

- add `push` handling
- safely parse JSON/text
- call `event.waitUntil(self.registration.showNotification(...))`
- add `notificationclick`
- close clicked notification
- focus an existing same-origin window or open a validated existing relative URL
- fallback to `/notifications`
- use payload `tag` as the notification tag
- preserve existing fetch/cache/install/activate logic

## Existing reminder screen

Review `src/services/reminders/reminders.service.ts`:

- do not assume `/events/:id/remind` or `/api/reminders` exists until backend-confirmed routes are agreed
- local storage is only a cache
- no local reminder state is the durable source of truth
- preserve unrelated reminder UI behavior

## Frontend tests

Mock:

- Notification API
- PushManager
- PushSubscription
- service worker
- fetch/cookie API calls

Test permission only after button click, denied/dismissed/unsupported states, registration, duplicate endpoint refresh, ownership conflict, opt-out of one browser and all browsers, safe URL fallback, notification click, and in-app announcement fallback.
