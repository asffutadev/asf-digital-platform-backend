# ASF Production Runbook

## Release
- Build and test both applications.
- Apply forward database migrations before the application release.
- Deploy the backend, verify `/health` and `/ready`, then deploy the frontend.
- Roll back to the previous artifact and restore a migration backup only when the migration is reversible.

## Database migration
- Commit generated Drizzle migrations and snapshots.
- Prefer additive, backward-compatible migrations.
- Test forward and rollback procedures on a disposable database before production.

## Incident response
1. Page the on-call owner and open an incident channel.
2. Record start time, impact, affected flows, and current hypotheses.
3. Stabilize traffic or roll back the affected release.
4. Verify `/health`, `/ready`, database connectivity, error rate, and latency.
5. Preserve logs and metrics.
6. Publish a postmortem within two business days.

## Postmortem template
- Incident summary and impact
- Detection and timeline
- Root cause and contributing factors
- What worked and what did not
- Action items with owner and due date

## Disaster recovery
- Use managed PostgreSQL automated backups and point-in-time recovery.
- Store migrations and application artifacts separately from the database.
- Restore to a clean environment quarterly and verify login and public content reads.
