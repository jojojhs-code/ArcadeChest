# Arcade Chest ads + store notes (2026-12-26, awaiting Jad approval)

## Placements implemented in code
- **Banner:** hub bottom only. Never during gameplay.
- **Interstitial:** when returning from a game to hub (between games). Shared cap: max 1 per 2 minutes, max 12/day, first game protected, no-fill never blocks.
- **Rewarded:** opt-in hub button "+100 coins". `rewardedHint` switch reserved for hint/undo rewards.
- **Remote switches:** `src/adsConfig.ts` defaults all on; optional JSON override via `EXPO_PUBLIC_ARCADE_ADS_CONFIG_URL` (+ key) — use a separate `arcade_ad_config` table/row, never Maya's. Flip without rebuild.
- **Family-safe:** SDK request config max rating G, non-personalized requests; UMP consent then ATT then init (Maya order).

## Blocked: real AdMob IDs (browser task for parent)
Create in AdMob (same publisher pub-2656311439085627): iOS app bundle `com.vitaiq.arcadechest`, Android app package `com.vitaiq.arcadechest`; units banner/interstitial/rewarded each; set G/General + block dating/sex/social/messaging like Maya. Then replace: `app.json` plugin App IDs (currently Google TEST App IDs), `src/ads.native.ts` REAL_UNITS (currently null = production serves no ads). Never reuse Maya units.

## Store/privacy changes required (no longer Data Not Collected)
- App Privacy: declare data collected by AdMob (identifiers, usage/diagnostics, coarse location as per Google's label guidance), tracking question per ATT use; update privacy policy with AdMob/ATT/UMP section before submission.
- Age rating: ads present; keep family-safe declaration honest.
- Marketing URL: `https://jojojhs-creator.github.io/` (root, for app-ads.txt verification; file already live/correct for publisher). Support/privacy URLs should become Arcade-specific pages.
- Description: remove "no ads" claims; screenshots must not show test ads (banner placeholder is dev/web only).
- Google Play: Ads declaration = contains ads; Data safety section for AdMob; target audience declaration consistent with G-rated family-safe ads.
