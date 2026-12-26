# Delivery plan

1. Foundation. Package Java 21 API, Docker, PostgreSQL and Redis. Migrate identities and profiles. Secure auth and evaluator provisioning. Verify docs, health, tests and runbook.
2. Orders and payments. Define ownership and cancellation matrix, test legal transitions, concurrent idempotency, webhook freshness and replay protection. Commit READY with outbox.
3. Location. Validate rider pings and Redis GEO queries, heartbeat expiry, offline and capacity filters.
4. Dispatch. Publish outbox to Streams, recover pending work, expire offers, retry nearest candidates and lock acceptance. Test contention and crash recovery.
5. Tracking and AI. Authorize subscriptions, stream status, position and ETA. Introduce tool-calling provider with owner-scoped reads and delay classification.
6. Validation. Run G1, G2 and evaluator load scenario. Measure latency and invariant violations. Consider bonus work only after passing.
7. Deployment. Configure hosted services and secrets, smoke test public API, audit contracts and documentation. Optional demo dashboard.

Close each phase with evidence in PROGRESS.md and AI_USAGE_LOG.md. Wait for explicit scope before starting another.
