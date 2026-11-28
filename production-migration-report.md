# Production migration report

## Status

Checkpoint, migration command, and read-only verification are complete. Stopped before deployment or public endpoint checks because the production migration ledger differs from the repository journal and a related schema constraint does not match the migration definition.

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
- The repository journal has **39** entries (`idx` 0 through 38). This differs from the count of 38 that was supplied for comparison.

## Migration and verification

- `npm run db:migrate` completed successfully with the verified production URI held only in a fresh PowerShell process.
- The post-run migration ledger count remains **38**. Its latest row has the timestamp and hash for `0038_sour_dragon_lord.sql`; the stored hash matches the local migration file.
- Verification results: configuration statuses remain one `draft` and one `published`; `website_settings.active_theme_id` is `classic-auditoria`; `website_configurations.theme_id` is absent; `announcements.is_public` is `boolean NOT NULL DEFAULT false`; `website_sections.image_asset_id` is `uuid`; the website section config FK is present; the section image FK points to `media_assets` with `SET NULL`; and the publish-history `published_by` FK points to `users` with `SET NULL`.
- `website_sections` remains at 12 rows.

## Ledger reconciliation

- The missing ledger timestamp is `1789941653340`, journal index 22: `0022_rich_quentin_quire`.
- That migration adds `users.department_id`, `users.gender`, and a department FK with `ON DELETE RESTRICT`.
- Both columns exist in production, but the department FK is named `users_department_id_fkey` and reports `NO ACTION`, rather than the migration's `users_department_id_departments_id_fk` and `RESTRICT`.
- The discrepancy is not repaired. No additional database changes were made during this read-only investigation.

## Stop condition

Do not deploy until the missing ledger entry and the differing department FK definition are reconciled. CMS-specific schema verification passed, but the production schema/history is not an exact match for the checked-in migrations.

The production connection string was not displayed in command output or written to a file; it was cleared from the clipboard after use.
