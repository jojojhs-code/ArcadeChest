# Arcade Chest — Build 2 Improvements Brainstorm
Status: GREEN LIT by Jad 2026-12-26 18:36 Dubai — Build 2 implemented (sound+haptics, daily coins/streak, how-to, difficulty/hint/undo per game, deep logic fixes all 14). Ads/IAP/daily-challenge boards remain Build 3.
Date: 2026-12-26. Basis: Jad tested build 1 on TestFlight: "still needs so much work... learn mechanism of each game deeply and implement it." Legal teardown only: classic/public mechanics, original code/art/design, no copied code/assets.

## Diagnosis: why build 1 feels thin vs reference
Reference wins on: instant play, bright readable boards, springy motion on every touch, sound+haptics, difficulty ramp, daily/streak return loop, hints/tokens, ads between games, constant new games. Build 1 has correct logic for 14 games but: no sound, limited difficulty tiers, few hints/undo, no resume, no daily/streak, glyph icons instead of illustrated art, some animations are pops not true motion (2048 slide, Snake interpolation, drag in Wood/Solitaire).

## P0 — Feel (every game)
1. Sound pack (original synthesized): tap, place, merge pitch-rise, win arpeggio, lose, flip, drop, splash/boom; mute toggle; respect silent switch.
2. Haptics map: light tap / success / error already; add selection tick, heavy on sunk/win.
3. True motion: 2048 tile slide entities, Snake interpolated body, Wood drag-and-drop with lift+shadow, Solitaire drag cards, Word staggered flip, Memory 3D flip, Connect4 bounce settle, Checkers piece slide.
4. Illustrated game icons + hub art (original, teal/gold), bigger PLAY cards, last-played + best score on card.
5. How-to-play sheet per game (1 screen, animated example), pause/resume, restart confirm only mid-game.
6. Persistence/resume: leave and return to exact board (Sudoku, Solitaire, Matching, Word, Minesweeper, Wood, Checkers, Warship).
7. Difficulty tiers everywhere + first-game easy onboarding ramp.
8. Daily challenge + streak + coins/tokens economy (earn by playing, spend on hints/undo), achievements, stats page.
9. Ads phase: banner hub only, interstitial between games capped, rewarded hint/undo/extra life, Remove Ads IAP; family-safe G rating like Maya's Feast, remote on/off switches.
10. Accessibility: larger text option, colorblind-safe palettes (Word/Sudoku/Matching), reduced motion.

## Per-game mechanism depth
1. Matching Numbers: combo timer bar, undo, stage goals (clear in X adds), drag-to-pair, line connecting pair, particles, no-moves shuffle rescue, daily board.
2. Warship: aim crosshair + coordinates, place-your-own fleet drag/rotate, salvo mode, smarter AI probability map, ship art, explosion/splash animation, 2-player pass-and-play.
3. Snake: smooth interpolation, bonus food timer, speed levels/walls modes, skins, wrap mode, length/speed HUD, game-over slow-mo.
4. 2048: true slide+merge animation, hint engine, undo, 5x5/undo tokens, target modes (512/1024/2048), score floaters.
5. Sudoku: Easy/Med/Hard/Expert, notes mode, hint with explanation, timer, mistake limit option, daily puzzle, auto-check toggle.
6. Minesweeper: difficulty sizes, hint safe-cell, question-mark flags, chord, best times per difficulty, explosion reveal animation.
7. Memory: peek start, timer, streak, grid sizes 4x4/4x5/6x6, themes (gems/foods/animals original art), 2-player turns.
8. Tic Tac Toe: Easy/Med/Hard/Impossible, AI starts alternate, 2-player, first-to-5 match, win-line draw animation.
9. Connect 4: column aim preview, difficulty, undo, 2-player, drop bounce + disc shine, threat highlight in easy.
10. Solitaire: drag cards, undo, hint finder, draw-1/draw-3, score+timer, winnable deals, auto-complete animation cascade, card art faces.
11. Word Guess: staggered flip, daily word, streak stats, hard mode (must use hints), bigger dictionary validation, share result grid.
12. Wood Blocks: drag-and-drop, rotate piece, combo streak multiplier, preview line-clear glow, rescue piece, daily board.
13. Hangman: hint letter (penalty), streak, categories picker, difficulty lives, figure animation/face, phrase mode.
14. Checkers: undo, Easy/Hard AI depth, captured tray, move slide animation, forced-capture highlight, 2-player, draw offer/resign.

## P1 — Retention/content
- Add games in waves: Chess puzzles, Dominoes, Ludo, Mahjong match, Water sort, Nonogram, Sliding puzzle, Simon, Pool/billiards mini, Bowling.
- Weekly tournament leaderboard (separate Supabase), friends challenge codes offline.
- Themes/skins unlockable with coins; seasonal hub.
- Localization AR/EN first (RTL), then top store languages.

## Suggested build order after green light
Build 2 (feel): sound+haptics, true motion top 5 (2048/Snake/Wood/Solitaire/Word), difficulty+hint+undo per game, resume, illustrated icons.
Build 3 (loop): daily+streak+coins+achievements, ads+Remove Ads, stats.
Build 4 (content): +6 games, 2-player modes, localization.

Note: partial local edits toward some Build 2 items were started then stopped on Jad instruction 2026-12-26 12:38; nothing pushed, no Codemagic build, no screenshots. Await green light before continuing/verifying.
