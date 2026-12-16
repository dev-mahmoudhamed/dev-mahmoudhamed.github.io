When I started building **[UniBase](https://unibase-web.pages.dev)** — a self-hosted Go + Angular web client for **PostgreSQL, SQL Server, MySQL, MongoDB, and Redis** — convenience was only half the goal.

Every developer who works across multiple environments knows that moment of panic: you think you are running a query on local or staging, and suddenly realize the tab was pointed at production.

## Making Risk Visible

Instead of burying environment labels in tiny dropdown text, connections tagged **Prod** in UniBase get an unmistakable **red warning border** around the workspace. You know which environment you are touching before you type a single character.

## Gating Destructive Statements

Visual cues help, but muscle memory is fast. Before executing any write or schema statement — `UPDATE`, `DELETE`, `DROP`, `ALTER`, `TRUNCATE` — on a Prod-tagged connection, UniBase intercepts the run and requires explicit confirmation.

## Guardrails for Long Queries & Large Grids

- **Cancellable queries:** every query runs with cancellation support and a **10-minute timeout** so runaway SQL doesn't hang the Go server.
- **1,000-row cap:** result grids are capped so an accidental `SELECT *` won't freeze your browser tab.

Tooling should make the right thing effortless and the dangerous thing deliberate.
