<a href="https://ilrein.github.io/rampage/"><img src="docs/banner.webp" width="100%" alt="3,000 little players stand on a red meadow and spell Rampage. A wolf runs through, they scatter, and they find their places again."></a>

<h3 align="center">A world for thousands of players, written in Blood</h3>

<p align="center">
You write the rules of the game. Rampage runs the world.<br>
An open source framework for massively multiplayer online games, in <a href="https://github.com/anomalyco/blood">Blood</a>, the new language from the makers of OpenCode.
</p>

<p align="center">
<a href="https://ilrein.github.io/rampage/"><b>Website</b></a> ·
<a href="#try-it">Try it</a> ·
<a href="#write-a-game">Write a game</a> ·
<a href="#how-it-works">How it works</a> ·
<a href="#how-fast-is-it">How fast is it?</a> ·
<a href="#whats-next">What’s next</a>
</p>

> [!WARNING]
> **This is an experiment.** Blood is early pre-alpha, and so is Rampage. Nobody has audited Blood's
> cryptography or our use of it. Don't run it for real players.

Rampage runs the world at a fixed tick, logs players in, encrypts their traffic, sends each of them only what is
near them, delivers chat, and saves their characters. When one server isn't enough, it splits the world over several.

![A player walks east through a band of blue light. The status line changes from server 1 to server 2, and nothing else does.](docs/crossing.webp)

*The example game, in a browser. The blue light is the border between two servers. Watch the top left as the player in
yellow walks through it: server 1 becomes server 2.*

## Try it

You need Linux or macOS and Blood 0.0.23 ([how to install it](https://github.com/anomalyco/blood#get-started)).

```sh
git clone https://github.com/ilrein/rampage && cd rampage
blood pkg fetch                                        # once: the database packages
blood test
blood run --release arena.server.main                  # the example game, on UDP port 7777
blood run --release arena.bots.main -- 1000 10         # in another terminal: 1,000 bots for 10 s
```

To play it yourself, leave the server running, and in another terminal:

```sh
blood run --release gateway.main                       # then open http://localhost:8080
```

Open it in a normal and a private window to meet yourself.

Set `RAMPAGE_DB=world.db` to keep characters in a SQLite file, and stop the server with Ctrl-C to save
everyone first. Set `RAMPAGE_KEY` to 64 hex digits (`openssl rand -hex 32`) in every terminal to lock out
anyone without the key.

For names and passwords, run the accounts service too, with the same key in all three terminals:

```sh
export RAMPAGE_KEY=...                                 # 64 hex digits, the same everywhere
blood run --release accounts.main -- 8081 accounts.db 1
RAMPAGE_ACCOUNTS=127.0.0.1:8081 blood run --release gateway.main
```

Neither speaks HTTPS, so passwords would cross the network in the clear. For anything but your own machine, put a
web server that does HTTPS in front of the gateway. If it adds `X-Forwarded-For`, set `RAMPAGE_BEHIND_PROXY=1`,
or all players share one limit on login attempts.

### One world on two servers

Two arenas side by side, with guilds and whispers that reach across. Each line needs its own terminal, and all of
them these settings:

```sh
export RAMPAGE_KEY=...                                 # 64 hex digits, the same everywhere
export RAMPAGE_ROW=127.0.0.1:7777,127.0.0.1:7778       # the servers, from west to east
export RAMPAGE_HALL=127.0.0.1:7700                     # where guilds and whispers live
export RAMPAGE_DB=world.db
```
```sh
blood run --release social.main -- 7700 guilds.db
RAMPAGE_FIELD=1 blood run --release arena.server.main -- 0 60 120
RAMPAGE_FIELD=2 blood run --release arena.server.main -- 0 60 120
blood run --release gateway.main
```

Walk east until you meet the blue light: behind it, the other server runs the world. For company, run
`blood run --release arena.bots.main -- 100 60` with the same settings: 100 bots that wander across for a minute.
In the chat, type:

| | |
|---|---|
| `/w Bram hello` | Whisper to someone, wherever they are. `/r` answers the last whisper |
| `/guild create Night Owls` | Found a guild |
| `/guild invite Bram` | Invite someone, who then types `/guild accept` or `/guild decline` |
| `/g hello` | Talk to your guild |
| `/guild list`, `leave`, `kick`, `promote`, `demote`, `lead` | Run it |

![Two browsers side by side. Ada plays on server 1 and Bram on server 2, a few metres apart. They whisper and share a guild chat.](docs/two-servers.png)

*Ada and Bram play on different servers. They see each other, talk, fight, trade and share a guild.*

## Write a game

A game is a type that implements `rampage.Game`:

```rust
struct Meadow {}

impl rampage.Game for Meadow {
    // Someone enters the world. `saved` is what `save` answered last time, or `None` for a new character.
    fn join(mut _g: Self, w: rampage.World, _character: u64, saved: Option<Vec<u8>>) -> rampage.Entity {
        let x = if saved is .Some(d) { std.bytes.load_u32_le(d, 0).to_i32() } else { w.size / 2 }
        rampage.Entity { kind: 1, hp: 100, x, y: w.size / 2 }
    }

    // One tick of the world. Players' inputs are already in the entities.
    fn tick(mut _g: Self, mut w: rampage.World) {
        for i in 0..w.entities.len() { w.entities[i].x += w.entities[i].input.dx.to_i32() }
    }

    // A player said something. Everyone within 20 m hears it.
    fn message(mut _g: Self, mut w: rampage.World, from: u32, lane: u64, bytes: [u8]) {
        let .Some(at) = w.find(from) else { return }
        w.tell_near(w.entities[at].x, w.entities[at].y, 20_000, lane, bytes)
    }

    // What to remember about a player.
    fn save(_g: Self, e: rampage.Entity) -> Vec<u8> {
        let d: Vec<u8> = []
        d.push_u32_le(e.x.to_u32())
        d
    }
}
```

The compiler holds you to it: these functions can't reach the network, a file or the clock, so a game
rule can never make the world wait, and tests can replay any moment exactly.

![Wolves drop gold, and two players trade it, in the browser](docs/arena.png)

[`examples/arena`](examples/arena) is a whole game: movement, wolves, attacks, gold, trading and guilds, with a
server and load-test bots. [`examples/zones`](examples/zones) is the shortest
example of a world on two servers. Run each line in its own terminal and watch a player walk back and forth across
the border:

```sh
blood run --release zones.server.main -- 1 zones.db
blood run --release zones.server.main -- 2 zones.db
blood run --release zones.walker.main
```

## How it works

### A crowd, without the lag

- **A fixed tick**, 20 a second by default. Each tick drops silent players, runs the game's rules and
  sends one snapshot to every player. If the server falls far behind, it skips ticks and counts them.
- **Only what is near.** A grid finds the entities within view. In a crowd, a player gets the closest
  200, and those in the far half of the view move at a quarter of the rate.
- **Only what changed.** Each snapshot is the difference from an older one that the player confirmed
  receiving. Nothing is resent: after a lost packet, the next snapshot builds on something older. Each
  is one packet of at most 1,200 bytes, and what doesn't fit waits for the next.
- **Every core.** The game's rules run on one thread, so they stay simple. Then all cores build and send
  the snapshots.
- **Slow motion instead of stutter.** When a battle is too big for the machine, ticks get longer, down to
  a quarter of the normal speed, and every client is told. The idea comes from EVE Online.

### Fair and safe

- **The server decides.** Clients send which way they push the stick and which buttons they hold,
  never where they are. A modified client can't teleport.
- **Fair hits.** The world remembers the last half second, so a game can judge a blow by what the attacker saw on
  their screen, whatever their delay.
- **Guaranteed messages.** Positions may get lost, because newer ones follow. Chat, loot and trades may not, so
  they travel in numbered lanes that arrive once and in order. A lost message in one lane doesn't hold up another.
- **Tickets, not passwords.** The game server never sees a password. A login service that shares a key with it
  hands out a ticket that is good for one character, one server, one use and a short time.
- **Sealed packets.** Every packet after the login is encrypted and signed with ChaCha20-Poly1305, and a
  copied packet is refused. A player whose phone changes networks just keeps playing.
- **No memory for strangers.** Until someone proves that they receive mail at their address and shows a valid
  ticket, the server remembers nothing about them, so forged addresses can't fill it up.
- **Limits on everyone.** What one player can send in a tick is capped, so a modified client can't slow the
  others down.
- **Whole-number positions**, in millimetres, so movement is the same on every machine.

### Nothing lost, nothing copied

- **Saves never block.** Characters are saved every 30 seconds and on leaving, by a task of its own. Each save
  carries a version number, so a server that froze and came back can't undo what happened since.
- **Trades are all or nothing.** When something passes between two players, both are saved in one database
  transaction, or neither is. Pulling the plug at the worst moment can't copy a sword.
- **Promises are stored first.** Nobody hears that they founded or joined a guild before the database has it.

### One world, many servers

- **More than one server.** A world can be split into zones, each run by its own process. A player's last save is
  stored before the next server lets them in, so a character is never in two places.
- **No walls between servers.** Neighbouring servers show each other who is near the border, every tick, so players see
  across it. Someone who walks over keeps walking on everyone's screen. What you see over there is only a picture. To
  hit a wolf there, or to be heard, your server tells the other one, and that one decides what happens to its own.
- **Trades across servers are all or nothing too.** One server lends the other its player's record, and that one stores
  both in one transaction. If it dies on the way, the lender tries to write its record itself. The database lets
  only one of them win, and that settles whether the trade happened. Players wait a moment, but no coin is copied or lost.
- **Friends across servers.** One small server, the hall, knows who is online where and keeps the guilds. The game
  servers log in to it like players do, so those lines are encrypted and guaranteed too. A message for someone who is
  just walking from one server to the next waits until they arrive. If the hall goes down, the game goes on without
  guilds and whispers until it's back.

### Tested by breaking it

The tests run the real server and real clients on Blood's simulated network and clock, dropping up to one
packet in three and delaying the rest by up to 120 ms. In one of them, two players keep crossing between two servers while
they whisper, and every line has to arrive exactly once. In another, someone watches a player cross to and fro, and must
never see them vanish, double or jump. In a third, players on two servers trade while servers crash, the line between
them breaks and the database fails, and the gold in the database must add up after every write. Two more try every order in which saves, crashes and
handoffs of a character can happen in a small model of two zones, and play long random games of trades, handoffs and
crashes, checking after every step that no coin was copied or lost.

### What's where

| Folder | What's in it |
|---|---|
| [`rampage`](rampage) | The server, the client, the protocol and the world |
| [`store`](store) | Saved characters, in SQLite, PostgreSQL or memory |
| [`cluster`](cluster) | Splitting the world over several servers |
| [`social`](social) | Guilds and private messages across servers |
| [`accounts`](accounts) | Names, passwords and login tickets |
| [`gateway`](gateway), [`web`](web) | Playing in a browser |
| [`docs`](docs) | The website, and the pictures on this page |
| [`examples`](examples) | A small game with bots to load it, and a world on two servers |

## How fast is it?

Measured on 25 December 2026 on a 4-core cloud machine, with the bots on the same machine and with encryption
and chat on. 100% means one full core.

![Bars of the server's share of a 4-core machine. 3,000 players in 100 by 100 metres took 75%.](docs/speed.svg)

| Players | Field | Server CPU | Sent per player | Ticks a second |
|---|---|---|---|---|
| 1,000 | 1 km × 1 km | 16% | 10 kbit/s | 20 |
| 3,000 | 1 km × 1 km | 47% | 15 kbit/s | 20 |
| 1,000 | 100 m × 100 m | 72% | 160 kbit/s | 20 |
| 2,000 | 100 m × 100 m | 204% | 180 kbit/s | 20 |
| 3,000 | 100 m × 100 m | 298% | 175 kbit/s | 20 |
| 4,000 | 60 m × 60 m | 293% | 110 kbit/s | 10, in slow motion |

On two fields of 100 m side by side, with a server each, 1,500 bots wandered back and forth, and both servers kept
their 20 ticks a second. All of that ran on the same machine.

The table shows single 8-second runs over loopback, not the internet. The bots compete with the
server for the same cores. In three runs of the last row, between none and 6%
of them weren't in the game at the end.

## What's next

- **More that spans servers:** parties, friend lists, auctions.
- **Interest by importance:** update a party member or a target more often than a passer-by.
- **Bigger tests**, over the real internet and with bots on other machines.
- **An audit** of everything about tickets and encryption.

## Standing on shoulders

Rampage borrows from those who did this before: delta snapshots from Quake III, login tickets from
[netcode](https://github.com/mas-bandwidth/netcode), slow motion from EVE Online, and server handoff with one owner per
character from the many frameworks that split a world over processes.

## Licence

[MIT](LICENSE)
