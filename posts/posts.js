/**
 * How to publish a new blog post:
 * 1. Copy one object below and add it to the TOP of window.BLOG_POSTS.
 * 2. Give it a unique `slug` (used in post.html?slug=your-slug).
 * 3. Write your article in standard Markdown inside `content`.
 *    Supports: ## headings, **bold**, *italic*, `inline code`,
 *    ```lang fenced code blocks```, > blockquotes, - lists, and [links](url).
 */

window.BLOG_POSTS = [
  {
    slug: 'from-25-minutes-to-20-seconds',
    title: 'Cutting a Legacy .NET Batch Job from 25 Minutes to 20 Seconds',
    date: '2026-11-18',
    tags: ['.NET', 'Performance', 'SQL Server'],
    summary: 'How eliminating N+1 queries, replacing loops with a single JOIN, and batching inserts cut execution time by ~99%.',
    content: `
When a background job takes **25 minutes** to process a single batch, it stops being an implementation detail and starts blocking operations.

While working on a legacy data-processing module at LIG, I dug into why a routine run was taking nearly half an hour. The culprits were classic database anti-patterns hiding inside normal-looking C# loops.

## 1. The N+1 Query Trap

Inside the main loop, the code was querying the database per record to check whether a related entity already existed. Multiply a small round-trip by thousands of records and network latency dominates everything.

**The fix:** preload the lookup keys once into memory using a \`HashSet<T>\` so existence checks become **O(1)** instead of a database round trip.

\`\`\`csharp
var existingIds = await _db.Records
    .Select(r => r.ExternalId)
    .ToHashSetAsync(ct);

foreach (var item in incoming)
{
    if (existingIds.Contains(item.ExternalId))
        continue;
    // process new item
}
\`\`\`

## 2. Replacing Multi-Round-Trip Loops with One JOIN

Several enrichment steps were pulling parent entities first and then fetching child rows in separate queries. Consolidating those into a **single lean SQL JOIN** let the database engine do what it is built for, returning only the projected columns we actually needed.

## 3. Swapping Row-by-Row Inserts for Bulk Operations

Calling \`Add()\` followed by \`SaveChanges()\` inside or around large batches generates huge change-tracker overhead and round trips. Switching to **BulkExtensions** bulk inserts pushed throughput orders of magnitude higher.

> End-to-end execution dropped from **25 minutes to 20 seconds** — roughly a **99% reduction** without changing the hardware.

## Takeaway

Most "slow backend" problems are not solved by clever micro-optimizations in C#. They are solved by counting your database round trips and looking closely at how data actually moves.
`
  },
  {
    slug: 'prod-safety-guard-in-unibase',
    title: 'Why I Built a Production Safety Guard into UniBase',
    date: '2026-10-12',
    tags: ['Go', 'Databases', 'Tooling'],
    summary: 'Designing a browser-based client for 5 database engines where Prod connections visibly warn you before writes or schema changes.',
    content: `
When I started building **[UniBase](https://unibase-web.pages.dev)** — a self-hosted Go + Angular web client for **PostgreSQL, SQL Server, MySQL, MongoDB, and Redis** — convenience was only half the goal.

Every developer who works across multiple environments knows that moment of panic: you think you are running a query on local or staging, and suddenly realize the tab was pointed at production.

## Making Risk Visible

Instead of burying environment labels in tiny dropdown text, connections tagged **Prod** in UniBase get an unmistakable **red warning border** around the workspace. You know which environment you are touching before you type a single character.

## Gating Destructive Statements

Visual cues help, but muscle memory is fast. Before executing any write or schema statement — \`UPDATE\`, \`DELETE\`, \`DROP\`, \`ALTER\`, \`TRUNCATE\` — on a Prod-tagged connection, UniBase intercepts the run and requires explicit confirmation.

## Guardrails for Long Queries & Large Grids

- **Cancellable queries:** every query runs with cancellation support and a **10-minute timeout** so runaway SQL doesn't hang the Go server.
- **1,000-row cap:** result grids are capped so an accidental \`SELECT *\` won't freeze your browser tab.

Tooling should make the right thing effortless and the dangerous thing deliberate.
`
  },
  {
    slug: 'one-xunit-pipeline-for-12-microservices',
    title: 'Standardizing xUnit CI Pipelines Across 12 .NET Microservices',
    date: '2026-08-24',
    tags: ['.NET', 'CI/CD', 'Testing'],
    summary: 'Adding an automated unit-test stage across every Baton service using a single shared YAML template.',
    content: `
In a platform split across **12 .NET microservices**, drift happens quietly. One service runs tests on every pull request, another skips them, and a third uses slightly different build flags.

On **Baton**, we wanted every service to share the exact same quality gate without maintaining 12 copies of the same CI YAML file.

## One Shared Template

Instead of duplicating pipeline steps per repository, I extracted the restore, build, and \`xUnit\` + \`Moq\` test execution into **one shared YAML template** and wired all 12 service pipelines to reference it.

\`\`\`yaml
stages:
  - template: templates/dotnet-test-stage.yml
    parameters:
      buildConfiguration: Release
\`\`\`

## Why It Pays Off

- **Zero copy-paste maintenance:** updating a .NET SDK version or test rule happens in one place.
- **Consistent feedback:** every PR across all 12 services gets the same automated verification before merge.
- **Confidence to refactor:** paired with shared pagination, filtering, and Slack logging packages, teams can ship changes across service boundaries safely.
`
  }
];
