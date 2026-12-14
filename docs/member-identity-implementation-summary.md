# ASF FUTA Member Identity Contract

## Summary

Member identity consists of structured given name (`firstName`), surname (`lastName`), and the existing authoritative `gender`. The legacy `name` full-name field remains available and is never parsed to populate structured names. Greetings should use `firstName`; derive `Bro.` from `gender: "Male"` and `Sis.` from `gender: "Female"`. If gender is unavailable, show the given name without a title.

The frontend source project is not present in this repository. This document defines its exact contract and integration requirements.

## Architecture findings

- PostgreSQL with Drizzle ORM defines `users` in `src/db/schema/users.ts`; migrations use `src/db/migrations/`.
- `POST /api/auth/register` validates using `auth.validation.ts`, persists through `auth.service.ts` and `auth.repository.ts`, and returns identity fields via `auth.controller.ts`.
- Password login and magic-link verification read the same persisted user row and return its identity fields.
- `requireAuth` loads the user into `req.user`; `GET /api/auth/me` serializes that authenticated user.
- `GET` and `PUT /api/users/profile` use the self-service users controller, validation, and repository. Profile responses omit `passwordHash`.
- Gender is collected as required `Male`/`Female` at registration and is used in announcement audience filtering. Self-service profile updates do not allow gender changes.
- There are no frontend source files in this repository matching the proposed frontend paths.

## Canonical identity interface

```ts
export interface MemberIdentity {
  firstName: string | null;
  lastName: string | null;
  gender: "Male" | "Female" | null;
}
```

The existing `name` field is returned alongside these fields for backward compatibility. Authentication context keeps the existing broad `string | null` gender typing to tolerate legacy database values; new registrations remain restricted to `Male` or `Female`.

## Name entry, validation, and precedence

- Frontend registration labels must be **First Name** and **Surname**. `firstName` is the member's actual given name; `lastName` is their family name. For example, for full name `AFOLABI Temiloluwa`, submit `firstName: "Temiloluwa"` and `lastName: "Afolabi"`.
- New clients should send both structured names. Both fields remain optional together to preserve the existing registration contract for older clients. Sending only one is rejected. Names are trimmed, required to be non-empty when supplied, and limited to 100 characters.
- `name` remains required, trimmed, and limited to 255 characters under the existing registration validation. It is not parsed or overwritten when structured names are added or edited.
- Legacy accounts and old registrations retain `firstName: null` and `lastName: null` until the member supplies their actual names. No automatic split or uppercase-surname heuristic is applied.
- Profile updates accept either structured field independently, allow explicit `null` to clear one, and leave omitted fields unchanged. `gender` is not accepted as an editable profile field.
- Gender validation remains unchanged: registration requires `Male` or `Female`. The frontend derives the title from that returned value. Missing/unknown gender means no title, not a guess.

## API examples

All examples use the existing `{ success, data, message }` envelope where applicable. Unrelated fields are omitted for clarity.

### Registration request

```json
{
  "email": "member@example.com",
  "password": "example-password",
  "name": "AFOLABI Temiloluwa",
  "firstName": "Temiloluwa",
  "lastName": "Afolabi",
  "departmentId": "computer-science",
  "gender": "Male",
  "academicLevel": "100 Level"
}
```

### Registration response

```json
{
  "success": true,
  "data": {
    "id": "member-id",
    "email": "member@example.com",
    "name": "AFOLABI Temiloluwa",
    "firstName": "Temiloluwa",
    "lastName": "Afolabi",
    "gender": "Male",
    "departmentId": "computer-science",
    "academicLevel": "100 Level",
    "roles": ["Member"]
  },
  "message": "Registration successful."
}
```

### Login response

`POST /api/auth/login` returns the same identity fields alongside the existing login data, including `mustChangePassword` and `roles`.

```json
{
  "success": true,
  "data": {
    "id": "member-id",
    "email": "member@example.com",
    "name": "AFOLABI Temiloluwa",
    "firstName": "Temiloluwa",
    "lastName": "Afolabi",
    "gender": "Male",
    "mustChangePassword": false,
    "roles": ["Member"]
  }
}
```

### Magic-link verification response

`POST /api/auth/verify` includes the same identity fields in its `data` object:

```json
{
  "success": true,
  "data": {
    "id": "member-id",
    "email": "member@example.com",
    "name": "AFOLABI Temiloluwa",
    "firstName": "Temiloluwa",
    "lastName": "Afolabi",
    "gender": "Male",
    "roles": ["Member"]
  }
}
```

### `GET /api/auth/me`

Identity fields are included alongside existing account and authorization context.

```json
{
  "success": true,
  "data": {
    "id": "member-id",
    "email": "member@example.com",
    "name": "AFOLABI Temiloluwa",
    "firstName": "Temiloluwa",
    "lastName": "Afolabi",
    "gender": "Male",
    "accountStatus": "Active",
    "roles": ["Member"],
    "executiveOffices": [],
    "dashboards": [],
    "capabilities": []
  }
}
```

### `GET /api/users/profile`

The profile includes identity fields and safe profile attributes; it never includes `passwordHash`.

```json
{
  "success": true,
  "data": {
    "id": "member-id",
    "name": "AFOLABI Temiloluwa",
    "firstName": "Temiloluwa",
    "lastName": "Afolabi",
    "gender": "Male",
    "departmentId": "computer-science",
    "phoneNumber": null
  }
}
```

### `PUT /api/users/profile`

Partial update request:

```json
{
  "firstName": "Temiloluwa",
  "lastName": "Afolabi"
}
```

Updating one field preserves the other:

```json
{
  "firstName": "Temiloluwa"
}
```

Send `null` to clear a structured name. Omitted values remain unchanged. The success response returns the updated safe profile, including `firstName`, `lastName`, and `gender`. Privileged fields and `gender` are not modified by ordinary profile requests.

### Legacy member response

No values are inferred from the existing full name:

```json
{
  "success": true,
  "data": {
    "name": "AFOLABI Temiloluwa",
    "firstName": null,
    "lastName": null,
    "gender": "Female"
  }
}
```

The member can add the actual given name and surname through `PUT /api/users/profile`, without re-registering. A frontend may display the returned full `name` in legacy areas, but must not parse it into structured fields. With this example, a greeting title may be `Sis.` only because the explicit `gender` is `Female`; if gender is null or unknown, omit the title.

## Database and migration safety

Migration `0047_structured_member_names.sql` adds nullable `first_name` and `last_name` columns only. It does not modify existing names, gender values, or member records.

Before revising the migration, the configured test and deployment database URLs were inspected read-only. Neither database had a `0047` migration record, and neither had any structured identity columns. Therefore the still-unapplied `0047` migration was updated to add only the two structured name columns. The revised migration was then applied to the dedicated test database for integration verification; the configured deployment database was not changed. Other unconfigured environments were not verifiable and should be checked before release.

Apply the revised migration before deploying backend code that reads the new columns. Existing clients remain compatible because the existing required registration fields are unchanged and structured fields can be omitted together. Frontend registration should be updated to collect and send both fields. No production data was modified.

## Frontend integration

The frontend should:

1. Label registration inputs `First Name` and `Surname`.
2. Send their values as `firstName` and `lastName`, independently of the legacy full-name `name`.
3. Use `firstName` for greeting text when available; do not extract it from `name`.
4. Derive `Bro.` for `gender === "Male"` and `Sis.` for `gender === "Female"`. Omit a title when gender is unavailable or unrecognized.
5. Allow legacy members to complete/update their structured names through the profile endpoint.

No frontend code was changed because its source project is not in this repository.

## Changed files

- `src/db/schema/users.ts`: nullable first- and last-name columns.
- `src/db/migrations/0047_structured_member_names.sql` and `src/db/migrations/meta/_journal.json`: unapplied, additive name-only migration.
- Auth validation/repository/service/controller, `src/modules/auth/auth.types.ts`, and `src/middleware/requireAuth.ts`: validate, persist, type, and serialize structured names consistently.
- User profile validation/repository: accept partial structured name edits while retaining existing protected fields.
- `tests/auth.test.ts`, `tests/users.test.ts`, and `tests/memberIdentity.validation.test.ts`: cover identity propagation, registration compatibility, legacy nulls, no parsing, partial edits, gender and protected fields.

## Verification

Verified:

- `npm test -- tests/memberIdentity.validation.test.ts` — passed (6 tests).
- `npm test -- tests/users.test.ts` — passed (11 tests).
- `npm test -- tests/auth.test.ts -t "POST /api/auth/register|GET /api/auth/me \\(session from register\\)|POST /api/auth/login \\(correct password\\)"` — passed (7 tests; 5 skipped by the focused filter).
- `npx tsc --noEmit` — passed.
- `npm run build` — passed.
- `npx drizzle-kit check` — passed.
- `git diff --check` — passed.

The full `npm test -- tests/auth.test.ts tests/users.test.ts` was also attempted. The user-profile suite initially depended on a department missing from the test fixture; its setup now selects a configured department and the focused suite passes. The full auth run has one existing president-account fixture failure, so auth was rerun with the registration, login and session-restoration cases selected. Production endpoints have not been tested.
