When a background job takes **25 minutes** to process a single batch, it stops being an implementation detail and starts blocking operations.

While working on a legacy data-processing module at LIG, I dug into why a routine run was taking nearly half an hour. The culprits were classic database anti-patterns hiding inside normal-looking C# loops.

## 1. The N+1 Query Trap

Inside the main loop, the code was querying the database per record to check whether a related entity already existed. Multiply a small round-trip by thousands of records and network latency dominates everything.

**The fix:** preload the lookup keys once into memory using a `HashSet<T>` so existence checks become **O(1)** instead of a database round trip.

```csharp
var existingIds = await _db.Records
    .Select(r => r.ExternalId)
    .ToHashSetAsync(ct);

foreach (var item in incoming)
{
    if (existingIds.Contains(item.ExternalId))
        continue;
    // process new item
}
```

## 2. Replacing Multi-Round-Trip Loops with One JOIN

Several enrichment steps were pulling parent entities first and then fetching child rows in separate queries. Consolidating those into a **single lean SQL JOIN** let the database engine do what it is built for, returning only the projected columns we actually needed.

## 3. Swapping Row-by-Row Inserts for Bulk Operations

Calling `Add()` followed by `SaveChanges()` inside or around large batches generates huge change-tracker overhead and round trips. Switching to **BulkExtensions** bulk inserts pushed throughput orders of magnitude higher.

> End-to-end execution dropped from **25 minutes to 20 seconds** — roughly a **99% reduction** without changing the hardware.

## Takeaway

Most "slow backend" problems are not solved by clever micro-optimizations in C#. They are solved by counting your database round trips and looking closely at how data actually moves.
