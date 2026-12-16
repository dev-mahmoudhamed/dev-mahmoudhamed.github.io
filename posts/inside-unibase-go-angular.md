> **A quick note before we start:** UniBase is a **learning project**, not a production product. I built it to get hands-on with **Go** and **Angular** on something more real than a to-do app. That's why the stack is Go + Angular, and it's also why some choices below are "good enough for a tool on my own machine" rather than "ready for a bank". Wherever that matters, I'll point it out.

[UniBase](https://github.com/dev-mahmoudhamed/UniBase) is a self-hosted web client for **PostgreSQL, SQL Server, MySQL, MongoDB and Redis**. You open one browser tab and browse or query all five. This post covers what's under the hood, as four small tutorials:

1. Serving Angular and Go from **one origin**
2. Storing connections and getting the **password to the server**
3. Running long queries with **long polling** (and why not SSE)
4. Handling **big result sets**, from the database to **virtual scrolling** in Angular

Each snippet below is a simplified version of the real code, so you can copy the idea without reading the whole repo.

Here is the whole picture first:

```
Browser (Angular app)
   │   same origin: http://localhost:5000
   ▼
Go server (Gin)
   ├── /api/...      → JSON API
   ├── /assets/...   → Angular build files
   └── anything else → index.html (the Angular app)
           │
           ▼
   PostgreSQL · SQL Server · MySQL · MongoDB · Redis
```

---

## 1. One origin: Go serves the Angular build

The usual setup is two servers. Angular runs on `localhost:4200`, the API runs on `localhost:5000`, and you configure **CORS** so they can talk to each other.

UniBase skips that. Angular is built into plain static files, and the **Go server serves those files itself**, next to the API. People call this pattern **serving the SPA from the backend**, and the trick that makes it work is called **SPA fallback** (also *history API fallback* or a *catch-all route*): any path that isn't an API route or a real file gets `index.html`.

### Step 1: Build Angular into static files

```bash
cd frontend
ng build --configuration production
# output: frontend/dist/frontend/browser/
#   index.html, main-XXXX.js, styles-XXXX.css, assets/...
```

After this, Angular is just HTML, JS and CSS files. No Node.js server is needed to run it.

### Step 2: Let Go serve the files and the API

```go
r := gin.Default()

distPath := "../frontend/dist/frontend/browser"
indexFile := filepath.Join(distPath, "index.html")

// 1) Static assets
r.Static("/assets", filepath.Join(distPath, "assets"))

// 2) The API lives under /api
api := r.Group("/api")
api.POST("/query/execute", handlers.ExecuteQuery)
// ... more routes

// 3) The fallback: everything else
r.NoRoute(func(c *gin.Context) {
    path := filepath.Join(distPath, c.Request.URL.Path)

    // A real file (main-XXXX.js, styles-XXXX.css)? Send it.
    if info, err := os.Stat(path); err == nil && !info.IsDir() {
        c.File(path)
        return
    }

    // Anything else: send the Angular app and let Angular decide.
    c.Header("Cache-Control", "no-cache")
    c.File(indexFile)
})
```

The order of these checks matters:

- `/api/...` goes to Go handlers.
- `/main-XXXX.js` is a real file in the build folder, so Go sends that file.
- `/` or `/some/angular/page` isn't a file, so Go sends `index.html`. Once you add Angular routes, this is what lets a page refresh on a deep link work instead of returning a 404.

**A small tip:** `index.html` is the only file that isn't hashed, and it's the file that points to the hashed bundles. If the browser caches it, users keep running the old version after a rebuild. `Cache-Control: no-cache` makes the browser check for a new version each time.

### Step 3: Keep `ng serve` for development

During development you still want hot reload, so the Angular dev server **proxies** `/api` calls to Go with `proxy.conf.json`:

```json
{
  "/api": {
    "target": "http://127.0.0.1:5000",
    "secure": false,
    "changeOrigin": true
  }
}
```

The Angular code always calls relative URLs like `/api/query/execute`, so the same code works in both modes.

### Why bother?

- **No CORS setup.** The browser sees a single origin, so there's nothing to configure.
- **A safer default.** Since Go sends no CORS headers, other websites you visit can't make your browser call the UniBase API. That matters for a tool that holds database passwords.
- **One command to run it:** `./run.sh` builds Angular, then starts Go on port 5000.

---

## 2. Connections and passwords: send once, then use a session ID

A database client needs your password. The question is how many times it travels, and where it ends up.

### Step 1: The browser keeps the list of saved connections

Saved connections (host, port, user, password) live in the browser's `localStorage`:

```ts
private saveConnections(): void {
  localStorage.setItem('db_connections', JSON.stringify(this.connectionsSignal()));
}
```

> **To be honest:** that's plain text in your own browser profile. It's fine for a learning tool that only runs on your machine. A production app should **not** do this (more on that below).

### Step 2: Connect once, get a session ID back

When you click a connection, Angular sends the settings **one time**:

```ts
// Angular
initializeConnection(connection: DatabaseConnection) {
  return this.http.post<ApiResponse>('/api/connection/initialize', connection);
}
```

Go checks that the credentials work, then keeps them **in memory** under a random ID:

```go
// Go: session package (simplified)
var (
    mu       sync.Mutex
    sessions = map[string]*entry{} // memory only, never written to disk
)

func StoreSession(config models.ConnectionConfig) (string, error) {
    b := make([]byte, 16)
    if _, err := rand.Read(b); err != nil { // crypto/rand, not math/rand
        return "", err
    }
    id := hex.EncodeToString(b)

    mu.Lock()
    sessions[id] = &entry{config: config, lastUsed: time.Now()}
    mu.Unlock()
    return id, nil
}
```

The response contains the `session_id`, the provider and the host. **The password is never sent back.**

### Step 3: From now on, only the session ID travels

```ts
// Angular keeps the ID for this tab only
sessionStorage.setItem('db_session_id', data.session_id);

// Every later call sends the ID, not the password
this.http.post('/api/query/execute', { sessionId, queryId, query });
```

On the Go side, each handler looks up the real settings:

```go
config, err := utils.GetSession(req.SessionID)
if err != nil {
    Unauthorized(c, "Session expired or invalid") // 401
    return
}
```

### Step 4: Build the connection string safely

Passwords with `@`, `:`, spaces or quotes break a connection string if you glue it together by hand. Go's `url` package escapes them for you:

```go
u := url.URL{
    Scheme: "postgres",
    User:   url.UserPassword(config.User, config.Password), // escapes special chars
    Host:   net.JoinHostPort(config.Host, strconv.Itoa(config.Port)),
    Path:   "/" + config.Database,
}
dsn := u.String()
```

SQL Server and MongoDB build their URLs the same way, and MySQL uses the driver's own `mysql.NewConfig()` + `FormatDSN()`.

### Step 5: Clean up, and handle a server restart

Sessions that haven't been used for 24 hours are deleted by a small background goroutine:

```go
go func() {
    for {
        session.CleanupExpiredSessions(24 * time.Hour)
        time.Sleep(time.Hour)
    }
}()
```

Because sessions only live in memory, a server restart forgets all of them. Angular handles that with an **HTTP interceptor**: on a `401`, it reconnects and retries the request once.

```ts
export const sessionRetryInterceptor: HttpInterceptorFn = (req, next) => {
  const connections = inject(ConnectionService);
  return next(req).pipe(catchError(err => {
    if (err?.status !== 401) return throwError(() => err);

    return from(connections.reconnect()).pipe(switchMap(sessionId => {
      // Never re-run a query on its own: it might be an UPDATE or DELETE.
      if (req.url.includes('/query/')) {
        return throwError(() => /* "Reconnected. Run the query again." */ err);
      }
      return next(req.clone({ body: { ...req.body, sessionId } }));
    }));
  }));
};
```

Retrying a tree click is harmless, but repeating someone's `DELETE` without asking is not, which is why queries are excluded.

### What protects the password, and what doesn't

| What | How |
|---|---|
| Sent over the network | Once per connect, not with every request |
| Stored on the server | In memory only, gone when the server stops |
| Returned to the browser | Never |
| Written to logs | No. Logs show the provider, the host and driver errors, never the request body |
| Who can reach the API | Only your machine: Go listens on `127.0.0.1:5000` by default |
| Stored in the browser | **Plain text in `localStorage`** (the weak spot) |

**For a production app** you would change the last row: keep secrets server-side in an encrypted store or a vault, use HTTPS, and add real user login so the browser never holds a database password.

---

## 3. Long queries: long polling (and why not SSE)

Some queries take seconds, some take minutes. A single HTTP request that hangs for 5 minutes is fragile: proxies time out, the tab sleeps, and there's no clean way to cancel it.

### The options

| Technique | How it works | Good for |
|---|---|---|
| **Short polling** | Ask "done?" every N seconds; the server answers right away | Simple, but wasteful and adds delay |
| **Long polling** | Ask "done?" and the server **holds the request** until it's done or a timeout passes | **One final answer** per job |
| **SSE** (Server-Sent Events) | One open connection; the server **pushes many events** to the client | Streams: progress, logs, live feeds |
| **WebSockets** | A two-way connection that stays open | Chat, collaboration, games |

UniBase uses **long polling**.

### How it works, step by step

1. Angular generates a fresh `queryId` (`crypto.randomUUID()`) and POSTs the query.
2. Go starts the query in a goroutine and **waits up to 30 seconds**.
3. Finished in time? It answers `200` with the results. Most queries end here, in a single request.
4. Still running? It answers `202 Accepted`. Angular waits 2 seconds and sends **the same request with the same `queryId`**. Go sees that this ID is already running and **attaches** to it instead of starting it again.
5. Repeat until it's done, cancelled, or 10 minutes pass.

### The Go side

```go
const (
    queryWaitTimeout = 30 * time.Second // how long one request is held
    queryMaxDuration = 10 * time.Minute // hard limit for any query
)

func ExecuteQuery(c *gin.Context) {
    // ... bind request, look up session ...
    key := req.SessionID + ":" + req.QueryID

    runningMu.Lock()
    // Already finished? Deliver the result.
    if val, found := queryCache.Get(key); found {
        runningMu.Unlock()
        respondOutcome(c, key, val)
        return
    }
    // Not running yet? Start it. Already running? Just attach to it.
    run, running := runningQueries[key]
    if !running {
        ctx, cancel := context.WithTimeout(context.Background(), queryMaxDuration)
        run = &runningQuery{done: make(chan struct{}), cancel: cancel}
        runningQueries[key] = run
        go runQuery(ctx, key, config, req.Query, run)
    }
    runningMu.Unlock()

    // Hold the request: whichever comes first wins.
    select {
    case <-run.done:
        val, _ := queryCache.Get(key)
        respondOutcome(c, key, val) // 200 + results (or the error)
    case <-time.After(queryWaitTimeout):
        Accepted(c, "query timeout", gin.H{"queryId": req.QueryID}) // 202: ask again
    }
}
```

When the goroutine finishes, it saves the result to a small in-memory cache and **closes the `done` channel**. Closing a channel wakes up *every* request waiting on it, which is a neat Go trick:

```go
func runQuery(ctx context.Context, key string, /* ... */ run *runningQuery) {
    defer run.cancel()
    result, err := provider.ExecuteQuery(ctx, config, query)
    // ... turn err into "Query cancelled" / "Query stopped after 10m0s" ...

    runningMu.Lock()
    queryCache.Set(key, outcome)
    delete(runningQueries, key)
    runningMu.Unlock()
    close(run.done) // wake up the waiting request
}
```

The result is deleted from the cache as soon as it's delivered, so results don't sit in memory.

**Cancelling** is just calling the context's cancel function. The driver stops the query, and the waiting request answers "Query cancelled":

```go
func CancelQuery(c *gin.Context) {
    // ...
    runningMu.Lock()
    run, ok := runningQueries[req.SessionID+":"+req.QueryID]
    runningMu.Unlock()
    if ok {
        run.cancel()
    }
}
```

### The Angular side

RxJS `expand` turns "call again until done" into a few lines:

```ts
this.queryService.executeQuery(sessionId, queryId, query).pipe(
  // If the server said "still running", wait 2s and ask again (same queryId)
  expand(response => response?.status === 'accepted'
    ? timer(2000).pipe(concatMap(() =>
        this.queryService.executeQuery(sessionId, queryId, query)))
    : EMPTY),
  // Ignore the "still running" answers, keep the final one
  filter(response => response?.status !== 'accepted'),
  last()
).subscribe(response => this.queryResult.set(response.data.results));
```

### Why long polling and not SSE here?

- **There's one answer, not a stream.** A query produces one result. SSE is built for many messages over time, and we'd use it to send one message and close.
- **We need POST with a body.** The browser's `EventSource` only does `GET` and can't set custom headers, so a 200-line SQL script would have to go in the URL. Long polling is just a normal `POST`.
- **It reuses everything we already have.** `HttpClient`, the 401 interceptor and the dev proxy all work as they are. SSE would need its own path for errors and reconnects.
- **Reconnecting is free.** If a request drops, the query keeps running on the server. The next request with the same `queryId` re-attaches to it.
- **No connection limit issues.** On plain HTTP/1.1 (like `localhost`), browsers allow about 6 open connections per host. Several tabs with open SSE streams can use them all up.

**When SSE would be the better choice:** if UniBase streamed progress ("12,000 rows scanned…") or server logs. Then there are many messages, and SSE fits.

---

## 4. Big results: cap on the server, virtual scroll in Angular

`SELECT * FROM orders` on a table with 5 million rows shouldn't crash the Go server, flood the network, or freeze the tab. UniBase deals with it in layers.

### Layer 1: The server reads row by row and stops at 1,000

`database/sql` gives you rows one at a time with `rows.Next()`. Nothing forces you to load all of them, so UniBase stops at a cap and sets a flag:

```go
const MaxRowsPerResultSet = 1000

set := models.ResultSet{Columns: columns, Rows: [][]interface{}{}}

for rows.Next() {
    if len(set.Rows) == MaxRowsPerResultSet {
        set.Truncated = true // tell the UI there was more
        break
    }
    rows.Scan(pointers...)
    set.Rows = append(set.Rows, row)
}
```

Memory stays flat no matter how big the table is, because only 1,000 rows are ever read.

### Layer 2: Send rows as arrays, not objects

```jsonc
// Instead of repeating column names in every row:
[{ "id": 1, "name": "Ali" }, { "id": 2, "name": "Sara" }]

// UniBase sends the column names once, then positional rows:
{ "columns": ["id", "name"], "rows": [[1, "Ali"], [2, "Sara"]], "truncated": false }
```

The payload is smaller, and it fixes a real bug: in a join like `SELECT a.id, b.id ...`, an object would keep only one `id`. Arrays keep both.

### Layer 3: MongoDB pages on the server

For collections, the browser asks for one page at a time (20 documents by default) with `skip` and `limit`. MongoDB does the paging:

```go
findOpts := options.Find().SetLimit(limit).SetSkip(skip)
// ...
total, _ := collection.CountDocuments(ctx, filter) // for "1–20 of 48,310"
```

```ts
const skip = (this.currentPage() - 1) * options.limit;
this.explorerService.getCollectionData(sessionId, collection, ctx, { ...options, skip });
```

### Layer 4: Virtual scrolling in Angular

Even 1,000 rows × 20 columns is 20,000 table cells. Rendering all of them makes scrolling choppy. **Virtual scrolling** renders only the rows you can see, plus a small buffer, and reuses them as you scroll.

The Angular CDK makes this a small change:

```ts
import { ScrollingModule } from '@angular/cdk/scrolling';

@Component({
  selector: 'app-results-viewer',
  imports: [ScrollingModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // ...
})
export class ResultsViewerComponent { /* ... */ }
```

```html
<!-- itemSize = the height of one row in px. The CDK uses it to work out
     which rows are visible and how tall the scrollbar should be. -->
<cdk-virtual-scroll-viewport [itemSize]="isCompact() ? 28 : 35" class="table-viewport">
  <div *cdkVirtualFor="let row of set.rows; let i = index" class="table-row">
    <div class="table-cell rn">{{ i + 1 }}</div>
    @for (column of set.columns; track $index) {
      <div class="table-cell" [style.width.px]="widths()[$index]">
        {{ formatValue(row[$index]) }}
      </div>
    }
  </div>
</cdk-virtual-scroll-viewport>
```

There are three things to get right:

- **Every row has the same height.** That's what lets `itemSize` work. Long values are cut off with an ellipsis and shown in full in a tooltip.
- **The header is outside the viewport**, so it doesn't scroll away. It's kept in line with horizontal scrolling with one line: `(scroll)="header.scrollLeft = $event.target.scrollLeft"`.
- **Column widths are computed once, from a sample.** A `computed()` signal measures the header and the **first 100 rows**, not all 1,000:

```ts
widths = computed(() => {
  const set = this.currentSet();
  if (!set) return [];
  const sample = set.rows.slice(0, 100);
  return set.columns.map((column, i) => {
    let chars = column.length;
    for (const row of sample) chars = Math.max(chars, this.formatValue(row[i]).length);
    return Math.round(Math.min(360, Math.max(72, chars * 8.2 + 30)));
  });
});
```

Finally, when `truncated` is `true`, the grid says *"Showing the first 1000 rows"*, so you never mistake a partial result for the whole table.

---

## Takeaways

- **Serving the SPA from the backend** gives you a single origin and no CORS headaches. You just need a fallback route and `no-cache` on `index.html`.
- **Send secrets once and pass a session ID after that.** Keep them in memory on the server and never return them. And be honest about where they're still exposed.
- **Long polling fits jobs that have a single answer.** Reach for SSE when you have a real stream of messages.
- **Large data needs limits in every layer.** Cap rows on the server, send compact JSON, page where the database can do it, and virtual scroll in the UI.

The code is on [GitHub](https://github.com/dev-mahmoudhamed/UniBase) if you want to read the real versions of these snippets.
