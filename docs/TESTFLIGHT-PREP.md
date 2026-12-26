# Arcade Chest — TestFlight / store prep (2026-12-26)

App: **Arcade Chest: Offline Games**, subtitle "No WiFi Mini Games"
Bundle / package: `com.vitaiq.arcadechest` (separate from Maya's Feast `com.vitaiq.mayasfeast` and VitaIQ)
Version 1.0.0, iOS build 1, Android versionCode 1. Expo SDK 54 / RN 0.81.5, owner `j.alshmaisani`.

## Done in code
- 14 playable offline games, hub with categories + Today's Pick, teal/gold identity, icon/splash, Fredoka/Baloo fonts, haptics, best scores in AsyncStorage. No ads/IAP wired yet (clean first build; add AdMob + RevenueCat after accounts below).
- `codemagic.yaml` iOS TestFlight workflow (same route as Maya's Feast: Codemagic free, ASC integration "codemagic", Xcode 26.4, BUILD_NUMBER var — bump every build).
- `eas.json` preview/production profiles (Android AAB via EAS like Maya's Feast).

## Blockers — accounts/records Jad (or browser task) must create
1. **App Store Connect**: new app record "Arcade Chest: Offline Games" with bundle ID `com.vitaiq.arcadechest` (register bundle ID in Certificates/Identifiers first if ASC doesn't offer it). This also locks the name. Then put the ASC app ID into `eas.json` submit.production.ios.ascAppId. Privacy: no data collected in v1 (no ads/analytics) — easy label. Age rating 4+ likely (no objectionable content; Warship is mild cartoon combat — declare honestly).
2. **Codemagic**: add this repo as a new app, reuse ASC integration "codemagic"; generate/fetch distribution certificate + App Store provisioning profile for `com.vitaiq.arcadechest` (automatic signing in workflow). Needs the code in a GitHub repo Codemagic can access (suggest new repo `jojojhs-code/ArcadeChest`, GitHub App access granted to it).
3. **GitHub**: create repo + push this folder. Muse GitHub App cannot create repos — Jad creates, Muse pushes.
4. **EAS**: create project (slug `arcadechest`, owner j.alshmaisani) and replace `extra.eas.projectId` TODO in app.json; generate Android upload keystore on first AAB build (back it up like Maya's Feast). EAS free iOS quota resets 2027-01-01; Codemagic is the iOS route anyway.
5. **Google Play**: new app under Nourish Labs, package `com.vitaiq.arcadechest`. NOTE: new personal-account apps need 12 testers × 14 days closed testing before production (same as Maya's Feast) — start closed test early, reuse tester list.
6. **AdMob** (phase 2): create separate iOS+Android apps + banner/interstitial/rewarded units, set G rating + family category blocks like Maya's Feast, add react-native-google-mobile-ads + ATT plugin, app-ads.txt domain via support URL. Not in build 1.
7. **RevenueCat** (phase 2): Remove Ads IAP (suggest $4.99) + coin/token packs later.
8. Store assets: screenshots from QC set (re-shoot at 1179×2556 for ASC), privacy policy + support URL pages (reuse nourish-privacy GitHub Pages pattern, new Arcade Chest section), description/keywords (offline games, no wifi, mini games, brain games, 2 player).

## Build order once records exist
1. Push to GitHub → Codemagic build 1 → TestFlight internal → Jad device test (touch/animation proof).
2. EAS Android AAB → Play closed Alpha → tester clock starts.
3. Fix pass → store listing → submit iOS review (manual release), Play production after tester requirement.
