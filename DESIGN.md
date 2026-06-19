# Plan-Jamp — Game Design Doc

A local **2-player split-screen** skydiving race. Two players leap from a plane and
race to the ground. The twist: the ground is the enemy. You want to fall *fast* to
land first, but you must open your parachute **before** you hit the dirt. Open as late
as you dare — latest safe deploy wins; one beat too late and you splatter.

> **Genre:** arcade / reaction / "chicken" risk-timing
> **Engine:** Phaser 3
> **Match format:** single round, instant-loss (first player to fail hands the win to the other)

---

## 1. The Fantasy

It's a game of nerve. Both skydivers fall side by side. Whoever keeps their chute closed
the longest falls the fastest and lands first — *but* the player who panics and opens too
late dies. The whole game is squeezing the most speed out of the drop without crossing the
line into a crash.

---

## 2. Match Flow

A single round runs through **3 phases**, played simultaneously by both players on a
**split screen** (left half = Player 1, right half = Player 2). The instant either player
fails a phase, the round ends and the **other player wins**.

```
  ┌─────────────────────────────────────────────┐
  │  PHASE 1 — JUMP        (must jump < 3s)       │
  │     ↓ both jumped                             │
  │  PHASE 2 — FREEFALL    (dodge obstacles)      │
  │     ↓ both survived                           │
  │  PHASE 3 — LANDING     (open chute in time)   │
  │     ↓                                         │
  │  WINNER = first to land SAFELY                │
  └─────────────────────────────────────────────┘
```

### Resolution rule (applies every phase)
- **A player fails → the round ends immediately → the other player wins.**
- **Both fail at (essentially) the same moment → draw.**

---

## 3. Phases in Detail

### Phase 1 — Jump from the Plane
- Both players ride a plane flying across the top of the screen.
- A **3-second countdown** starts. Each player must press their **ACTION** key to jump.
- **Jump in time** → you drop into freefall.
- **Miss the window** → your seat on the plane **explodes** → you lose.
- Jumping is independent per player; the round only advances to Phase 2 once *both*
  players have jumped (a player who failed to jump has already lost, ending the round).

**Design intent:** a pure reaction beat to open the round and punish hesitation.

### Phase 2 — Freefall / Obstacle Dodge
- Both players are now falling. The camera follows the descent.
- Obstacles appear in each player's lane (e.g. birds, hot-air balloons, other planes,
  debris). They scroll past as the player falls.
- Players **move LEFT / RIGHT** to dodge.
- **Hit an obstacle** → crash → you lose.
- Survive the obstacle gauntlet → continue toward the landing zone.

**Design intent:** skill/control section that separates a clean drop from a sloppy one.

### Phase 3 — Parachute & Landing (the climax)
- The ground rushes up. An **altitude readout** ticks down for each player.
- There is a **minimum safe altitude**: the chute needs a moment to inflate and slow you.
- Press **ACTION** to deploy the parachute:
  - **Open above the safe altitude** → you slow down and land safely.
  - **Open below it (too late)** → the chute can't save you → you crash → you lose.
  - **Open way too early** → safe, but you drift down slowly and *lose the race* (someone
    who opened later lands first).
- **Winner = the first player to touch down safely.** Optimal play = deploy at the latest
  altitude that still counts as safe.

**Design intent:** the heart of the game — a nerve duel where greed is rewarded right up
until it kills you.

---

## 4. Controls (split-screen, one keyboard)

| Action            | Player 1 (left) | Player 2 (right) |
|-------------------|-----------------|------------------|
| Move left         | `A`             | `←`              |
| Move right        | `D`             | `→`              |
| ACTION (jump / open chute) | `W` (or `Space`) | `↑` |

> ACTION is context-sensitive: it **jumps** in Phase 1 and **opens the parachute** in Phase 3.
> Movement keys are only active in Phase 2.

---

## 5. Win / Lose Summary

| Situation                                   | Result                        |
|---------------------------------------------|-------------------------------|
| Didn't jump within 3s                       | That player loses             |
| Hit an obstacle in freefall                 | That player loses             |
| Opened parachute too late (below safe alt)  | That player loses (crash)     |
| Landed safely first                         | That player **wins**          |
| Both crash / both fail same moment          | Draw                          |

---

## 6. Core Tuning Knobs

These numbers get balanced during playtesting:

- `JUMP_WINDOW` — time allowed to jump (~3.0s).
- `FALL_SPEED` — base freefall velocity (drives the race pace).
- `MOVE_SPEED` — horizontal dodge speed in Phase 2.
- `OBSTACLE_RATE` / `OBSTACLE_SPEED` — density and pace of the gauntlet.
- `SAFE_ALTITUDE` — lowest altitude a chute can still save you from.
- `CHUTE_DECEL` — how hard the chute slows you (and the descent speed under canopy).
- `GROUND_ALTITUDE` — where the ground is (0).

**Key balance goal:** the freefall→canopy speed gap must make "open late" genuinely faster
than "open early," so the risk is worth taking.

---

## 7. Screen Layout (split-screen)

```
 ┌──────────────────────┬──────────────────────┐
 │   PLAYER 1 VIEW       │   PLAYER 2 VIEW       │
 │   altitude: 1200m     │   altitude: 1200m     │
 │                       │                       │
 │        🪂             │            🪂          │
 │                       │                       │
 │   ~~~~ ground ~~~~     │   ~~~~ ground ~~~~     │
 └──────────────────────┴──────────────────────┘
```
Each half is an independent Phaser camera/viewport following its own player. A thin
divider separates them. HUD per side: altitude, current phase, speed/state.

---

## 8. Tech Notes

- **Phaser 3** (HTML5 / JS). Runs in the browser; easy to serve locally.
- Single round, local input → **no backend / no networking** needed.
- Suggested structure:
  - `index.html` — loads Phaser + the game.
  - `src/` — `main.js` (config + boot), one Scene per phase or one `RaceScene` with a phase
    state machine, plus `Player`, `Obstacle` helpers.
- Split screen via **two Phaser cameras** with `setViewport`, each `ignore`-ing the other
  player's objects, or two parallel scenes.

---

## 9. Open Questions / Future Ideas

- Best-of-N rounds and a scoreboard (currently single round).
- Phase 2 extra mechanic: tuck to speed up / spread to slow (control fall speed).
- Power-ups or wind gusts that push players sideways.
- Single-player vs simple AI opponent.
- Visual/audio polish: explosion on missed jump, chute-pop, ground impact, ambient wind.
