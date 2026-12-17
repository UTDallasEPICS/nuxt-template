# Dqlite container and Drizzle adapter plan

## Goal

Build a project-owned container that runs a dqlite node and exposes a private,
authenticated HTTP API for SQL operations. Add a Nuxt-side Drizzle SQLite proxy
adapter that forwards SQL and bound parameters to that API.

Keep the app's SQLite schema, migrations, Drizzle queries, and Better Auth
SQLite configuration. This is a process/network boundary, not SQL translation
or a MySQL-compatible service.

## Current findings and constraints

- A local Go dqlite bridge passed parameterized reads/writes, `DELETE ...
  RETURNING`, transaction commit/rollback, and the Better Auth OTP
  persistence/consumption/sign-in flow.
- That trial ran three dqlite nodes in one container. It did not validate
  separate-node networking, persistent node replacement, or failure tolerance.
- Dqlite replicates through Raft after nodes join. It does not provide automatic
  service discovery or safe cluster bootstrap by itself.
- The existing Marmot ECS service speaks MySQL on port `3316`; the stage Lambda
  currently uses a MySQL `DATABASE_URL`. Neither is compatible with the
  proposed HTTP API without integration changes.
- No SQLite data migration is in scope. Test only with disposable data.
- Do not deploy, alter Terraform/AWS resources, restart Marmot, or change
  unrelated work in the existing working trees as part of this plan.

## Proposed interfaces

### Container

Each container runs one dqlite node and an HTTP adapter backed by the
Canonical Go dqlite driver / `database/sql`.

- **Cluster port:** dqlite/Raft traffic, reachable only between database nodes.
- **Application port:** private HTTP API, reachable only by authorized app
  clients.
- **Persistent data:** one durable data directory/volume per node. Never share
  a node's live data directory between replicas.
- **Health:** liveness reports whether the process is running; readiness reports
  whether the node has joined and can serve database operations. Expose cluster
  membership/quorum information separately from simple process health.
- **Startup:** an explicit, guarded bootstrap action for the first node;
  additional nodes must join known peer addresses. Fail closed if discovery or
  join fails rather than silently starting a second cluster.

### HTTP SQL API

Agree and version the wire contract before implementing the client. Minimum
operations:

- `POST /v1/query`: SQL text, bound parameters, and optional transaction ID;
  return ordered columns/rows and relevant write metadata such as affected rows
  and last insert ID.
- Transaction begin, commit, and rollback operations. Keep each transaction
  pinned to one server-side `sql.Tx` for its lifetime; expire abandoned
  transactions safely and define behavior for disconnects/timeouts.
- Optional atomic batch operation only if a real caller needs it; document
  whether it is atomic rather than implying that a sequence of requests is.
- Consistent error responses that distinguish invalid SQL, constraint errors,
  unavailable/quorum errors, expired transactions, and retryable transport
  failures.
- Authentication, request/body limits, timeouts, and parameterized SQL. Keep
  the service private; do not expose an unauthenticated arbitrary-SQL endpoint.

Do not implement the MySQL wire protocol unless a separate requirement emerges.
Do not synthesize query results: in particular, return actual rows for
`RETURNING` statements.

### Nuxt / Drizzle adapter

Implement an app-side adapter using `drizzle-orm/sqlite-proxy`. It should map
Drizzle's `run`, `get`, `all`, and `values` methods to the HTTP contract,
preserve SQLite result semantics, and implement Drizzle transactions through
the explicit transaction lifecycle. Keep request/transaction context isolated
across concurrent Lambda invocations.

Replace the MySQL URL/driver integration only in the app integration phase.
Keep local `better-sqlite3` support available for development unless the
implementation proves that changing it is necessary.

## Staged implementation

### Stage 0 — Freeze the contract

1. Inventory actual Drizzle and Better Auth query patterns, result shapes,
   transaction behavior, and expected concurrency/timeouts.
2. Specify the HTTP request/response schema, transaction lifecycle, error
   mapping, authentication, limits, and versioning.
3. Decide how the app reaches a healthy node and how it handles node changes;
   do not assume a single stable endpoint provides failover automatically.

**Exit criteria:** contract covers parameters, result rows/metadata,
`RETURNING`, transactions, timeouts, and errors; no protocol ambiguities remain.

### Stage 1 — Build a single-node container

1. Create a small Go service embedding/starting one dqlite node with a stable
   configured address and persistent data directory.
2. Add the HTTP SQL API and liveness/readiness endpoints.
3. Add explicit configuration for listen addresses, node identity, data path,
   and seed peers. Bootstrap must be an explicit one-time mode, never the
   default for every container.
4. Add structured logs, graceful shutdown, resource limits, and a reproducible,
   pinned multi-architecture build.
5. Test all writes only against disposable local data.

**Exit criteria:** a fresh container starts, persists data across restart, and
passes API-level SQL and health tests without relying on hidden defaults.

### Stage 2 — Implement the Drizzle adapter

1. Implement `run`, `get`, `all`, and `values`, including correct ordered
   column/row mapping, bound values, booleans, timestamps, and empty results.
2. Implement explicit remote transactions with one transaction ID and
   server-side connection per transaction.
3. Map server errors to useful app errors. Define timeout/unknown-commit
   behavior; do not automatically retry non-idempotent writes when their
   outcome is unknown.
4. Connect the existing Drizzle schema and Better Auth adapter without
   changing schema or migrating data.

**Exit criteria:** existing representative app queries and Better Auth flows
work through the adapter; transaction rollback is verified to leave no changes.

### Stage 3 — Validate a real multi-node cluster locally

1. Run at least three separate containers with distinct persistent volumes and
   stable, mutually reachable node addresses.
2. Bootstrap exactly one node, join the others through configured peers, and
   verify membership on every node.
3. Verify writes/read results across nodes, leader changes, and restart/resume
   with a node's existing data.
4. Stop one node and verify the cluster continues to serve correctly with
   quorum; restore it and verify it rejoins. Also test loss of quorum and
   confirm writes fail rather than being acknowledged without commit.
5. Test empty-volume replacement as a controlled rejoin operation. Verify that
   it cannot accidentally bootstrap a parallel cluster.
6. Exercise concurrent clients, transaction isolation, request cancellation,
   abandoned transactions, large results, and adapter/Lambda timeout limits.

**Exit criteria:** data consistency and transaction behavior pass across
separate nodes; one-node loss behaves as expected; quorum loss fails safely;
replacement and rejoin are documented and repeatable.

### Stage 4 — Security and operational readiness

1. Restrict cluster traffic to database nodes and application HTTP traffic to
   authorized app workloads. Add credential rotation and TLS where required by
   the selected network boundary.
2. Add metrics/logging for query latency/errors, transaction age, membership,
   leader/quorum status, disk use, and restarts. Ensure SQL parameters and
   credentials are not logged.
3. Define per-node storage durability, backups, retention, restore testing,
   resource sizing, and recovery objectives.
4. Document upgrades, node replacement, cluster expansion/removal, and
   disaster recovery. Treat adding/removing members as an explicit operational
   workflow.

**Exit criteria:** security boundaries, backup/restore, alerts, and runbooks
are tested; failure modes and recovery guarantees are written down.

### Stage 5 — App integration proposal (not deployment)

1. Add the adapter to the app behind an explicit configuration switch.
2. Update the stage Lambda connection configuration and network contract only
   in a separately reviewed implementation change.
3. Run app tests, Nuxt typecheck/lint, and local integration/resilience tests.
4. Review expected deployment topology and cost before requesting authorization
   for any infrastructure change.

**Exit criteria:** app integration is ready for a separate deployment
authorization. This plan itself does not change Terraform or AWS resources.

## Out of scope

- Migrating existing SQLite data.
- Deploying the container to AWS or changing ECS/Lambda/Terraform.
- Restarting Marmot or changing its configuration.
- Providing MySQL protocol compatibility.
- Claiming high availability based only on multiple processes in one host or
  one container.
