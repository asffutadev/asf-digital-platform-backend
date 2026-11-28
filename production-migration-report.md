# Production migration report

## Status

Checkpoint and read-only preflight are complete. Stopped before running migrations, deploying, or checking public endpoints. No production schema or application changes have been made.

## Target and checkpoint

- Neon project: `ASF FUTA` (`round-lab-28336539`).
- Default branch: `production` (`br-rapid-frog-ayaguuar`).
- Database: `asf_futa`.
- Production compute host verified in Neon: `ep-gentle-frost-ayzpyy1i` (pooler hostname starts `ep-gentle-frost-ayzpyy1i-pooler`).
- Checkpoint branch: `pre-cms-checkpoint` (`br-frosty-bread-ay0hna9w`), created from `production` with data and schema; expiration set to Never.
- Checkpoint created: 2026-11-28 13:36:23 (console local time).

## Baseline

The requested baseline queries were run on `production`/`asf_futa`. The initial `updatedBy` column reference failed; the corrected `updated_by` query succeeded. Results:

- `website_configurations`: one `published` row at version 116 and one `draft` row at version 1.
- `website_sections`: 12 rows, six ordered sections for each configuration.
- Full query result JSON is saved in `production-migration-baseline.txt`. This local snapshot is intentionally not committed to the repository.

## Read-only preflight

Queried on the verified production host and database:

- `drizzle.__drizzle_migrations`: **38** rows.
- `website_configurations`: `draft` = 1; `published` = 1.
- `website_sections`: **12** rows.

## Stop condition

The production migration count of 38 is awaiting comparison with the migration journal in `src/db/migrations/meta/_journal.json`. Do not run `npm run db:migrate` until that comparison is confirmed.

No production connection string or credentials were read or recorded.