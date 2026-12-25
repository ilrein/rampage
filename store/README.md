# store

Keeps characters between sessions. The game turns a character into bytes; `store` keeps the bytes safe.

- **`store.Store`** is the interface: `load` a character, or `save` a batch. A batch is written whole or
  not at all, so a trade can't leave an item with both players or with neither.
- **`store.Sql`** keeps characters in SQLite or PostgreSQL. **`store.Memory`** forgets them at the end, for tests.
- **`store.Saver`** does the work on a task of its own, so the game's tick never waits for a database.

```rust
provide { sql.sqlite.Open("world.db", .{}), store.Sql } {
    store.create_tables()?
    let saver = store.Saver.new()
    defer store.Saver.release(move saver)
    scope {
        let worker = fork { saver.run() }
        saver.load(42)
        saver.save(1, [store.Save { character: 42, version: 1, data: std.bytes.of_str("a sword") }])
        // Every tick: while saver.collect() is .Some(answer) { .. }
        saver.close()
        worker.join_ok()   // everything handed in is saved now
    }
}
```

For PostgreSQL, provide `sql.pg.Pooled(pool)` instead of `sql.sqlite.Open`.

## Versions

Each save says which version it writes: the stored one plus 1, starting at 1. If someone else wrote the
character in the meantime, the save is refused as `Stale`. That way a server that froze and came back
can't undo what happened since. Tell players that a trade went through only after `Saved`. After
`SaveFailed`, save the same batch again: repeating a save that did get through is harmless.

## Speed

Measured on 25 December 2026 on a 4-core cloud machine, with 1 kB characters and the database on the same
machine. These are single short runs.

| | SQLite | PostgreSQL 16 |
|---|---|---|
| 10,000 saves handed in at once | 167 ms | 582 ms |
| 500 saves, one transaction each | 112 ms | 108 ms |
| 500 loads | 3 ms | 26 ms |

## Tests

`blood test store` uses SQLite. To run the same checks on PostgreSQL, set `RAMPAGE_TEST_PG` to the URL of
a database it may write to. It empties the `characters` table there.
