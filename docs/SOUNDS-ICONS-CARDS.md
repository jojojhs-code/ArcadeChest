# Sounds, icons, card art (2026-12-27)

## Sounds — modern per-game pack v2
`tools/gen_sounds.py` regenerates everything (filenames/API unchanged):
`assets/sounds/games/<game>-{tap,move,success,error,win}.wav` for all 20
games, generic UI `assets/sounds/{tap,success,error,win}.wav`, and the
`src/gameSounds.ts` require map. `playGameSound(gameId, kind)` in
`src/ui.tsx` is unchanged (eat/merge→success, flip/drop→move).

Soft synth only, no square waves/buzzers: layered inharmonic sine
partials per timbre (glass, marimba, felt, wood knock, water, card/paper
noise, metal, pop), quiet sub-octave body, filtered-noise touch
transient, stereo detune chorus, short cross-panned echo on
success/win. Each game has its own root note + success/win motif
intervals + timbre. Error is two soft descending felt notes. Loudness
normalized per kind (RMS target, soft peak ceiling ~0.92), short:
tap/move ≈0.2s, success ≈0.6s, error ≈0.45s, win ≈1.0s. Stereo
24 kHz/16-bit.

## No emoji — drawn icons
Audit of all `.ts/.tsx` for emoji/pictographs (U+1F000–1FAFF, dingbats,
geometric shapes, arrows, suits, etc.):

- Non-game files are now clean (only typographic — · ’ remain):
  hub glyphs removed (`App.tsx` GameDef has no `glyph`; Today's Pick
  shows the game's card art), ⭐/✓/▶/‹ and leading-space emoji leftovers
  replaced with drawn `Icon`s (star, flame, sound/mute, calendar,
  trophy, palette, hint, crown, check, play, back). `src/meta.tsx`
  achievements carry `IconName`s (play/star/medal/trophy/compass/
  calendar/flame/palette/crown); Paywall points use check icons.
  `src/icons.tsx` gained `back`, `compass`, `medal`.
- `src/ui.tsx` exports `cleanLabel()`: shared `Btn`/`Pill`/`Banner`
  strip pictograph glyphs from labels games pass (▶ ↻ ↩ ⌂ ★ ● …),
  keeping the words, so button/banner text is emoji-free even before
  game files are cleaned.
- Still in `src/games/*` (report only — parent/game agents own these;
  line numbers drift while they edit): pad arrows ▲▼◀▶ and DIR_ARROW
  ↑↓←→ (arcade, newgames2), Memory symbols ◆●▲■★✚✦⬢♥☀☾♠ + card-back
  ✦ (arcade), Connect4 pill ● (now stripped by Pill), checkers ♛/↻/↩
  (board), Bolt Sort nut glyphs ●▲★■◆♥✚☾✦♣♠✕, ▼, ✓ DONE, ★ banners/
  messages, ✕ notes/pill, ≫ BOOST (newgames1; Btn/Banner/Pill strip
  the label ones), Arrow Escape GLYPH ▲▼◀▶, Maze ⌂/pad arrows, Helix
  ⟲⟳ (newgames2), Solitaire suits ♠♥♦♣, card-back ◆, slot ↻, ActionBtn
  ↩/AUTO ↑ (puzzle — ActionBtn is game-local, not stripped). Comments
  with → are not user-visible. Suggested fix: drawn View shapes (like
  `src/icons.tsx`) for pad arrows, memory/nut symbols, suits and ♛.

## Card art = actual gameplay
All 20 `assets/cards/<game>.jpg` rebuilt at 720×493 (the hub card-art
aspect, ~172×118pt) by cropping real gameplay screenshots — no generic
AI art: 14 launch games from `~/workspace/arcadechest-screenshots-release/`,
6 newer games from `~/workspace/arcadechest-screenshots-scaling/*-L1.png`
(newest visuals). Crops centre on each board (numbers grid, warship
grid, snake+food, 2048 tiles, sudoku, mines, memory cards, tic-tac-toe,
connect-4 holes, solitaire tableau, word keyboard, blocks board+tray,
hangman gallows+blanks, checkers, bolt nuts, pet-queens regions, arena
start overlay, arrow board, maze, helix rings), with mild
saturation/contrast/sharpen and top/bottom scrims so the LEVEL/PLAY
tags stay readable. Contact sheet: `docs/card-art-gameplay-sheet.jpg`.
Note: tic-tac-toe/connect-4/mines screenshots are fresh boards (empty
cells/holes) and arena-snake is its start overlay — re-crop from a
mid-game screenshot if richer states are captured later. All 20 are
referenced from `App.tsx` GAMES `art:`.

## Level advance (`src/progress.tsx`)
`useLevel(gameId)` now also returns `advance(): Promise<number>` and
there is a standalone `advanceLevel(gameId): Promise<number>`:
level += 1 exactly, XP reset to 0, persisted, listeners/LevelBar
updated (badge pops), win sound + haptic, `interstitialNextLevel`
after 900 ms (remote switch / Remove Ads / shared cap still apply).
No double-count: if a win `award()` already crossed the threshold
within 60 s, the following `advance()` on Next Level is that same
level-up and adds nothing (overflow XP kept, no second celebration/ad);
if the award did not cross, `advance()` tops up and adds the one level.
Award-after-advance fills the new bar. Advance emits no XP, so it
never inflates the daily-challenge goal. Double-taps within 800 ms
advance once. Games: call `advance()` on every Next Level tap.
