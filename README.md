# Rampage

An experimental server framework for massively multiplayer online role-playing games, written in
[Blood](https://github.com/anomalyco/blood).

You write the rules of the game. Rampage runs the world at a fixed tick, keeps track of players over
UDP, and sends each of them only what is near them.

> **This is an experiment.** Blood is early pre-alpha, and so is Rampage. There are no accounts, no
> saved characters and no encryption yet. Don't run it for real players.

## Try it

You need Linux or macOS and Blood 0.0.23 ([how to install it](https://github.com/anomalyco/blood#get-started)).

```sh
blood test
blood run --release arena.server.main                  # the example game, on UDP port 7777
blood run --release arena.bots.main -- 1000 10         # in another terminal: 1,000 bots for 10 s
```

## Write a game

A game is a type that implements `rampage.Game`:

```rust
struct Meadow {}

impl rampage.Game for Meadow {
    // Where a new player starts.
    fn join(mut _g: Self, w: rampage.World) -> rampage.Entity {
        rampage.Entity { kind: 1, hp: 100, x: w.size / 2, y: w.size / 2 }
    }

    // One tick of the world. Players' inputs are already in the entities.
    fn tick(mut _g: Self, mut w: rampage.World) {
        for i in 0..w.entities.len() {
            let input = w.entities[i].input
            w.entities[i].x += input.dx.to_i32()
            w.entities[i].y += input.dy.to_i32()
        }
    }
}
```

[`examples/arena`](examples/arena) is a whole game: movement, wolves, attacks and respawning, with a
server and load-test bots.

## How it works

- **The server decides.** Clients send which way they push the stick and which buttons they hold,
  never where they are. A modified client can't teleport.
- **A fixed tick**, 20 a second by default. Each tick drops silent players, runs the game's rules and
  sends one snapshot to every player. If the server falls far behind, it skips ticks and counts them.
- **Only what is near.** A grid finds the entities within view. In a crowd, a player gets the closest
  200, and those in the far half of the view move at a quarter of the rate.
- **Only what changed.** Each snapshot is the difference from an older one that the player confirmed
  receiving. Nothing is resent: after a lost packet, the next snapshot builds on something older. Each
  is one packet of at most 1,200 bytes, and what doesn't fit waits for the next.
- **Every core.** The game's rules run on one thread, so they stay simple. Then all cores build and send
  the snapshots.
- **Joining takes a round trip.** The server answers `Hello` with a token derived from a secret and the
  sender's address, and stores nothing until that token comes back. Forged addresses can't join, fill
  memory or turn the server into a traffic amplifier.
- **Whole-number positions**, in millimetres, so movement is the same on every machine.

The tests run the real server and real clients on Blood's simulated network and clock, dropping one
packet in three and delaying the rest by up to 120 ms.

## How fast is it?

Measured on 25 December 2026 on a 4-core cloud machine, with the bots on the same machine, at 20 ticks a
second. 100% means one full core.

| Players | Field | Server CPU | Sent per player | Ticks skipped |
|---|---|---|---|---|
| 1,000 | 1 km × 1 km | 15% | 5 kbit/s | none |
| 1,000 | 100 m × 100 m | 72% | 150 kbit/s | none |
| 2,000 | 100 m × 100 m | 183% | 175 kbit/s | none |

The first version, which used one core and sent everything every time, could not keep up with the last
row. These are single short runs over loopback, not the internet.

## What's next

1. **Guaranteed messages:** chat, trades and loot, which must arrive.
2. **Saved characters:** log in, leave, and come back where you were.
3. **Encryption:** tokens and inputs travel in the clear today, so someone on the network path can
   read or take over a session.
4. **More than one zone:** split the world over several processes and hand players between them.
5. **A client you can see**, probably in the browser. That needs WebSocket or WebTransport next to UDP.

## Licence

[MIT](LICENSE)
