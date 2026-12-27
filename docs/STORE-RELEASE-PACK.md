# Arcade Chest — release pack (20 games, build 7 candidate)

## App Store metadata (ready to paste)
- Name: Arcade Chest Offline Games
- Subtitle: No WiFi Mini Games
- Promotional text: 20 offline mini games with levels, daily challenges and badges. No Wi-Fi, no account — just play anywhere.
- Description: Arcade Chest packs 20 classic and modern mini games into one bright offline collection: Matching Numbers, Warship, Snake, 2048, Sudoku, Minesweeper, Memory, Tic Tac Toe, Connect 4, Solitaire, Word Guess, Wood Blocks, Hangman, Checkers, Bolt Sort, Pet Queens, Arena Snake, Arrow Escape, Maze Roller and Helix Bounce. Every game has its own levels that get harder slowly as you progress, daily challenges, themes and badges. Play solo or pass-and-play with a friend. Works fully offline — perfect for travel, flights and waiting rooms. Contains ads; Remove Ads available as a one-time purchase.
- Keywords: offline games,mini games,no wifi,arcade,casual,puzzle,brain games,travel games,single player,snake,sudoku
- Category: Games / Casual / Puzzle. Age 4+ (family-safe G ads, category blocks).
- Marketing URL: https://jojojhs-creator.github.io/ (app-ads.txt verification)
- Support/privacy: Arcade-specific pages still to publish (browser/parent); do not submit with VitaIQ pages.

## Privacy / ads declarations
- Contains ads: YES (AdMob banners hub/results/modal, interstitials retry/next-level/powers/enter/swap/between capped 1/2min max12/day first60s+2 entries free, rewarded opt-in).
- Remove Ads IAP: remove_ads $4.99 non-consumable via RevenueCat (see REVENUECAT-REMOVE-ADS.md).
- App Privacy: NOT Data Not Collected anymore — declare AdMob identifiers/usage/diagnostics per Google guidance; ATT prompt present; UMP consent.
- No account, no fake leaderboard, progress stored on device.

## Screenshots
QC pack in workspace/arcadechest-screenshots-release/ (hub, daily, shop, badges,
paywall, all 20 games, snake proof). Store set: pick hub + Matching + Snake +
Pet Queens + Arena Snake + Helix (no ad placeholder visible in production build).

## Build gate
Do NOT trigger Codemagic/TestFlight or submit until Jad sees screenshots and green-lights.
Build number: 7 (app.json + codemagic.yaml) at green light; repack ci/assets
(assets) before push; verify restore in CI.
