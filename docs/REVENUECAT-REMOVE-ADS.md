# Arcade Chest Remove Ads — RevenueCat setup (browser task for parent)

Code done: `src/purchases.ts`, `src/Paywall.tsx`, hub 👑 Remove Ads button,
entitlement `no_ads` disables banner + interstitial and hides rewarded prompt.
Until setup below is live, paywall shows "coming soon" and grants nothing (no fake purchase).

## Price (Jad, 2026-12-27)
- `remove_ads` non-consumable: **$4.99** one-time.

## Browser setup needed
1. RevenueCat: create project "Arcade Chest"; add iOS app `com.vitaiq.arcadechest`
   (App Store Connect app 6852347616, needs ASC IAP key / shared secret per RC guide)
   and Android app `com.vitaiq.arcadechest` (Play Console service account per RC guide;
   Play app not created yet — Android can follow).
2. App Store Connect: create non-consumable IAP product id `remove_ads`, $4.99,
   display name "Remove Ads", description "Remove all ads forever", review screenshot
   (paywall screenshot from QC pack), submit with next app version.
3. Google Play (when Play app exists): one-time product `remove_ads`, $4.99, active.
4. RevenueCat: import products, create entitlement `no_ads`, attach remove_ads;
   offering `default` with package containing remove_ads.
5. Copy public SDK keys (iOS `appl_…`, Android `goog_…`) into build env:
   `EXPO_PUBLIC_REVENUECAT_IOS_KEY`, `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`
   (Codemagic env vars / eas.json env). Never commit secret keys.
6. Sandbox test purchase + restore on device before release; verify banner/
   interstitial/rewarded prompt disappear and stay off after reinstall+restore.

## Ads already live in build 4
Real AdMob units wired (iOS/Android banner/interstitial/rewarded, family-safe G).
Next build keeps them; Remove Ads owners skip ad init entirely.
