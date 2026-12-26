# Delivery plan

1. Foundation. Package Java 21 API, Docker, PostgreSQL and Redis. Migrate identities and profiles. Secure auth and evaluator provisioning. Verify docs, health, tests and runbook.
2. Orders and payments. Define ownership and cancellation matrix, test legal transitions, concurrent idempotency, webhook freshness and replay protection. Commit READY with outbox.
3. Location. Validate rider pings and Redis GEO queries, heartbeat expiry, offline and capacity filters.
4. Dispatch. Publish outbox to Streams, recover pending work, expire offers, retry nearest candidates and lock acceptance. Test contention and crash recovery.
5. Tracking and AI. Authorize subscriptions, stream reconciled status, live rider position and ETA, and provide tool calling with owner-scoped snapshots and deterministic delay classification. Validate expiry, disconnects, missed notifications and provider failure.
6. Validation. Run G1, G2 and evaluator load scenario. Measure READY-to-offer p50/p95/p99 and invariant violations. Include dense pickup areas with offline, full and already-offered riders. Measure candidate counts, Redis query and transfer latency, PostgreSQL lock waits and transaction duration during concurrent issuance, acceptance and delivery. Use the results to decide if tuning is needed. Consider bonus work only after passing.
7. Deployment. Configure hosted services and secrets, smoke test public API, audit contracts and documentation. Optional demo dashboard.

Close each phase with evidence in PROGRESS.md and AI_USAGE_LOG.md. Wait for explicit scope before starting another.
