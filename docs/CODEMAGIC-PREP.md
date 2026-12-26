# Arcade Chest — Codemagic prep (2026-12-26)

Repo: `jojojhs-code/ArcadeChest` (repo name unspaced; app display name **"Arcade Chest: Offline Games"**, subtitle "No WiFi Mini Games").
Bundle/package unchanged: `com.vitaiq.arcadechest`. Expo slug/scheme unchanged: `arcadechest`. Version 1.0.0, iOS build 1.

## Already in repo
- `codemagic.yaml` workflow `ios-testflight` ("Arcade Chest iOS TestFlight"): mac_mini_m2, Node 22, Xcode 26.4, automatic App Store signing for `com.vitaiq.arcadechest`, ASC integration named `codemagic` (same integration as Maya's Feast), publishes to TestFlight.
- Binary assets (icon/splash/fonts) are packed in `ci/assets.part.00.b64` (tar.gz, base64) because the GitHub snapshot push is UTF-8 only; the workflow's first step restores them byte-identical (verified locally). Re-pack `ci/` whenever `assets/` changes.
- `BUILD_NUMBER` in `codemagic.yaml` is hardcoded `"1"` — bump it for every new iOS build or the upload fails as a duplicate.

## Still needed (browser/account steps, in order)
1. **App Store Connect**: create app record named exactly **"Arcade Chest: Offline Games"** (spaced) with bundle ID `com.vitaiq.arcadechest` (register the bundle ID under Certificates, Identifiers & Profiles first if ASC doesn't offer it). This locks the spaced name — final availability check. Put the ASC app ID into `eas.json` `submit.production.ios.ascAppId` afterwards.
2. **Codemagic**: add `jojojhs-code/ArcadeChest` as a new app (grant the Codemagic GitHub App access to this repo), select the `ios-testflight` workflow from `codemagic.yaml`.
3. **Signing**: in Codemagic, generate/fetch an Apple Distribution certificate + App Store provisioning profile for `com.vitaiq.arcadechest` (automatic signing; reuse the existing `codemagic` ASC integration — no new API key needed).
4. **First build**: start `ios-testflight` manually on `main`; it restores assets, `npm install`, Expo prebuild, pods, builds IPA, submits to TestFlight. Watch the first run for scheme/workspace naming from prebuild.
5. **EAS/Android later**: create EAS project (replace `TODO-CREATE-EAS-PROJECT` in `app.json`), generate + back up Android upload keystore on first AAB, create Play app under Nourish Labs (12 testers × 14 days closed test applies — start early).

## Notes
- Build 1 has no ads/IAP/analytics: privacy label "no data collected", age rating likely 4+.
- Native touch/animation still needs Jad's phone via TestFlight (web QC only so far).
