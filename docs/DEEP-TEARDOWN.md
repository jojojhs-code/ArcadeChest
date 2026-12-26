# Arcade Chest — Deep Legal Teardown & Quality Spec
Date: 2026-12-26. Sources: public App Store listing (Offline Games - No Wifi Games, id6448104157, Jindoblu Limited, v3.17.1, 4.7★ AE / ~397K ratings cited earlier, 232.8MB, Remove Ads + token packs), public reviews/search summaries, classic game rules. **No decompiling, no extracted code/assets/art/sounds, no pixel-copy layouts.** Mechanics below are classic/public rules implemented originally in deep-teal+gold Arcade Chest identity.

## Why reference wins (learn, don't copy)
1. Generic search name + 20+ familiar games, one tap to play, fully offline, no account.
2. Short self-contained sessions; variety > depth; steady new-game updates.
3. Accessible touch: swipe/tap/drag only, immediate visual feedback, readable bright boards, quick restart.
4. Ads between games, Remove Ads IAP, tokens for hints.
5. Reviews praise: cute animation, tons of games, offline travel use. Complaints: glitches, ads, size.
Our edge: 14 polished games, tiny size, no tracking in build1, family-safe ads later, better juice.

## Global motion/timing spec (Arcade Chest original)
- Press: scale .94-.96, spring back speed 30-45 bounciness 6-10, haptic light.
- Screen: fade+rise 120ms out, spring in. Card stagger 35ms.
- Success pop: scale .5→1 spring speed 24-30 bounciness 12-14; error shake 4×45ms ±7px; banner spring.
- AI reply delay: 350-650ms (feels thinking, not instant/dead). Disc/card drop/flip: 180-320ms.
- Snake tick 190→75ms; swipe threshold 18-24px, queue turns, no reverse.
- One-screen play: header+HUD+board+controls fit 393×852, no scroll needed; board square where classic.
- Every game: score/best or tally, New Game, win/lose banner, haptics, saved best, zero-friction restart.

## Per-game mechanics / fix targets
1. Matching Numbers: 9-col, pair equal/sum10 neighbours incl diagonal+wrap, combo timer, hint cost, add numbers, row collapse, valid-target glow, drag/tap.
2. Warship: 8×8 fleet 4/3/3/2 no-touch, hit=shoot again, hunt/target AI, sunk reveal, accuracy, shuffle.
3. Snake: swipe+pad, queue, speed ramp, food pulse, head eyes, pause, best.
4. 2048: 4×4 square, slide+merge once/tile, spawn 90%2/10%4, score=gain, win2048 continue, gameover check, tile pop; **board must be 4 cols square**.
5. Sudoku: valid generated puzzle unique-ish, givens distinct, peer highlight, notes?/mistakes, remaining counts, erase.
6. Minesweeper: safe first tap, flood reveal, flags+long press, timer, mine counter, chord maybe.
7. Memory: 4×4 flip 220ms, mismatch flip back ~650ms, moves/pairs/best, matched glow.
8. TicTacToe: minimax AI, win line highlight, tally, AI delay.
9. Connect4: 7×6, drop animation bounce, alpha-beta AI, win highlight, column preview.
10. Solitaire: Klondike draw1, tap select/destination, double-tap foundation, auto, undo ideally, stock recycle.
11. Word Guess: 5×6, duplicate-letter scoring correct, keyboard state, shake invalid, hint.
12. Wood Blocks: 8×8, drag/tap preview ghost, 3 pieces, row+col clear together, score/combo, gameover when none fit.
13. Hangman: categories, 6 misses draw parts, keyboard used state, reveal word.
14. Checkers: mandatory captures, multi-jump, kinging, AI, captured counts, legal-move dots.

## Design differentiation
Deep teal/gold chest identity, jewel cards, Fredoka/Baloo, gold PLAY tags. Not competitor cream/orange layout/art. Illustrated glyphs are original text/SVG-like marks; future illustrated icons.

## Fixes applied 2026-12-26 (v2)
- Layout: game screens vertically centred, arcade board width corrected (2048 square 4×4, was wrapping), swipe termination lock + continuous chained swipes.
- Snake: faster start/ramp, empty-cell food spawn (no freeze).
- 2048: Undo, brighter tiles, synchronous state lock.
- Memory: pairs ref, game-id card keys (no face leak), longer reveal.
- TicTacToe: input lock, AI blunders 32% (winnable); Connect4: lock, gravity timing by fall distance.
- Matching: digit colour coding, combo cap ×8, hint timer cleanup.
- Warship: sunk-ship halo auto-marked both sides, AI delay 700→480ms.
- Wood Blocks: +6 shapes (5-line, plus, S/Z, 2×3), red ghost on collision, auto-advance tray selection, bigger tray pieces.
- Checkers: 3-ply alpha-beta minimax AI, crown glyph, Kinged message preserved.
- Sudoku: uniqueness-solver generation (exactly one solution), box peer highlight, gold box borders, pad counts clamped.
- Minesweeper: flag cap 10, chording, auto-flag on win, 250ms long-press.
- Solitaire: AUTO restricted to provably safe cards unless all face-up.
- Word/Hangman: no immediate repeat target, DEL label, scaled letter slots.
- Pop animation no longer re-fires on boolean tick flips.
QC: tsc clean, expo web export passes, headless Chrome hub+14 games, zero console/page errors, screenshots-v2 + gameplay-proof.mp4. Native touch/animation still needs Jad device/TestFlight proof. Remaining premium gaps (next): 2048 slide animation with tile entities, Snake interpolation, Wood drag-and-drop, Solitaire drag + card art, Word flip reveal, persistence/resume, difficulty tiers, sound.
