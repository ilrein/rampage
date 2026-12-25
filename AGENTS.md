# Working on Rampage

- Blood is new, so don't write it from memory: run `blood guide`, `blood guide traps`, and
  `blood map --sig 'std.sys.Net.*'` for signatures. The compiler version is pinned in `workspace.blood`.
- Before you commit: `blood check && blood lint && blood test`. For network changes, also run
  `blood test --seeds 50 -k loss`.
- `rampage/` is the framework. It knows nothing about any game's rules; those live in `examples/`.
- Anything read from a socket is hostile. Decoders answer `None`, never trap, and nothing is stored for
  an address that hasn't proved it is real.
- The server's tick must not allocate per player: reuse the buffers in `Server`.
