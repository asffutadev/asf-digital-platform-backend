# ASF FUTA Member Identity Contract

## Summary

The full `name` value is the sole stored name. API responses derive `firstName` from the first whitespace-separated token and `lastName` from the remaining tokens for compatibility. Greetings use the derived first token; derive `Bro.` from `gender: "Male"` and `Sis.` from `gender: "Female"`. If gender is unavailable, show the name without a title.

The frontend handoff contract is documented in `asf-frontend/docs/MEMBER_NAME_FRONTEND_HANDOVER.md`.

## Architecture findings

- PostgreSQL with Drizzle ORM defines `users` in `src/db/schema/users.ts`; `name` is the only stored name field.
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

## Name entry, derivation, and precedence

- Registration sends one required `name` string. Do not send or persist separate name columns.
- Split after trimming and collapsing whitespace: the first token is `firstName`; all remaining tokens, joined with one space, are `lastName`. If there is no second token, `lastName` is `null`. This preserves multi-word remainder names without guessing which token is a family name.
- `name` remains required, trimmed, and limited to 255 characters. It is authoritative; any legacy `firstName`/`lastName` registration properties are ignored.
- `firstName` and `lastName` remain in response objects as computed compatibility fields. Clients may derive them from `name` instead.
- Profile updates should send `name`. For compatibility with existing clients, the profile endpoint accepts `firstName`/`lastName` and recombines them into the stored `name`; these are not stored separately.
- `gender` is not accepted as an editable profile field.
- Gender validation remains unchanged: registration requires `Male` or `Female`. The frontend derives the title from that returned value. Missing/unknown gender means no title, not a guess.

## API examples

All examples use the existing `{ success, data, message }` envelope where applicable. Unrelated fields are omitted for clarity.

### Registration request

```json
{
  "email": "member@example.com",
  "password": "example-password",
  "name": "Temiloluwa Afolabi",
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
    "name": "Temiloluwa Afolabi",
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
    "name": "Temiloluwa Afolabi",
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
    "name": "Temiloluwa Afolabi",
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
    "name": "Temiloluwa Afolabi",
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
    "name": "Temiloluwa Afolabi",
    "firstName": "Temiloluwa",
    "lastName": "Afolabi",
    "gender": "Male",
    "departmentId": "computer-science",
    "phoneNumber": null
  }
}
```

### `PUT /api/users/profile`

Preferred full-name update request:

```json
{
  "name": "Temiloluwa Afolabi"
}
```

The response includes the derived compatibility fields. Existing clients may still send name parts; the backend recombines them into `name`.

```json
{
  "name": "Temiloluwa Afolabi",
  "firstName": "Temiloluwa",
  "lastName": "Afolabi"
}
```

The success response returns the updated safe profile, including `firstName`, `lastName`, and `gender`. Privileged fields and `gender` are not modified by ordinary profile requests.

### Existing full-name response

Name parts are derived from the existing full name using the same whitespace rule:

```json
{
  "success": true,
  "data": {
    "name": "Temiloluwa Afolabi",
    "firstName": "Temiloluwa",
    "lastName": "Afolabi",
    "gender": "Female"
  }
}
```

Profile changes update the full `name`; members do not need to re-register. A greeting title may be `Sis.` only because the explicit `gender` is `Female`; if gender is null or unknown, omit the title.

## Database and migration safety

The login error caused by a missing `first_name` column is fixed by removing that column from the runtime Drizzle model and deriving response values from `users.name`. No production schema migration is required for login. The historical `0047_structured_member_names.sql` migration remains in migration history, but the application no longer depends on the columns it adds.

## Frontend integration

The frontend should:

1. Collect and submit one full `name`.
2. Derive the greeting name from the first non-empty whitespace-separated token.
3. Keep the remaining tokens intact for display where a full surname/remainder is needed.
4. Derive `Bro.` for `gender === "Male"` and `Sis.` for `gender === "Female"`. Omit a title when gender is unavailable or unrecognized.
5. Update profiles by sending the full `name`.

Existing `firstName` and `lastName` response fields are computed for transition compatibility; do not treat them as independent persisted fields.

## Changed files

- `src/db/schema/users.ts`: `name` is the only persisted name value.
- Auth and profile APIs derive compatibility fields from `name`; profile updates recombine legacy name-part requests.
- `tests/auth.test.ts`, `tests/users.test.ts`, and `tests/memberIdentity.validation.test.ts`: cover splitting, compatibility, profile updates, and whitespace edge cases.

## Verification

Current verification:

- Profile and name validation: 18 tests passed.
- Focused registration, login and session-restoration cases: 8 passed; 4 unrelated auth tests skipped.
- `npx tsc --noEmit` and `npm run build` — passed.
- `git diff --check` — passed.
- Production endpoints were not called, and no production migration was run.
