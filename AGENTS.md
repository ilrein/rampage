# Working on Rampage

- Blood is new, so don't write it from memory: run `blood guide`, `blood guide traps`, and
  `blood map --sig 'std.sys.Net.*'` for signatures. The compiler version is pinned in `workspace.blood`.
- On a fresh machine, run `blood pkg fetch` once.
- Before you commit: `blood check && blood lint && blood test`, and `node --test web/tests/*.mjs` if you touched `web/`. For network changes, also run
  `blood test --seeds 50 -k loss`.
- `rampage/` is the framework. It knows nothing about any game's rules; those live in `examples/`.
- Anything read from a socket is hostile. Decoders answer `None`, never trap, and nothing is stored for
  an address that hasn't proved it is real.
- The server's tick must not allocate per player: reuse the buffers in `Server`.
- When something passes between two players, call `World.traded` in the same tick, or a crash could copy it.
- A character's saves go through `Books`, which decides the order. Never write to `store` around it.
- What stands across a border is in `Beyond`, never in `World.entities`, so no rule can change what another server
  owns. Keep it that way: ask the owner with `Beyond.tell`.
- When something passes between players on two servers, use `Beyond.deal` (`rampage/deal.blood`), and run
  `blood test --seeds 100 -k "two servers trade"` after any change there or in `rampage/books.blood`.
- What players type with a slash goes to the hall (`social/hall.blood`). Its rules do no I/O, so test them there. A change
  to a guild is announced only once it is stored, and who hears it is worked out at that moment.
- If you change a message in `rampage/wire.blood`, raise `PROTOCOL` and update `web/protocol.js` too. `web/social.js`
  mirrors `social/items.blood`.
- `docs/` is the website. GitHub Pages serves it as it is, without a build step. `docs/herd.js` draws the little players.
- Build one thing at a time: two `blood build`s in one checkout can fail each other.
