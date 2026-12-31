# Arcade ads remote config (on-air, no new build)

Like Maya: Supabase `public.arcade_ad_config` id=1, `config jsonb`, public read RLS, fetched launch + every 5 min, cached, defaults offline. Separate from Maya `ad_config`.

Keys must match `ADS_CONFIG_DEFAULTS` in `src/adsConfig.ts` exactly. Generic keys such as `banners`, `interstitials`, or `rewarded` are ignored by the app: ads would fall back to shipped defaults, but the individual on-air placement switches would not work.

SQL (browser/parent run in Supabase SQL editor, Maya project or separate). This is rerunnable: it seeds every correct key, removes generic keys, and preserves any correct specific values/caps already in the row:
```sql
create table if not exists public.arcade_ad_config (id int primary key, config jsonb not null);
alter table public.arcade_ad_config enable row level security;
drop policy if exists "public read arcade ad config" on public.arcade_ad_config;
create policy "public read arcade ad config" on public.arcade_ad_config for select using (true);
insert into public.arcade_ad_config(id,config) values (1, '{"enabled":true,"bannerHub":true,"bannerResults":true,"bannerBottom":true,"interstitialBetweenGames":true,"interstitialRetry":true,"interstitialNextLevel":true,"interstitialPowers":true,"interstitialSwapGame":true,"interstitialEnterGame":true,"rewardedHints":true,"rewardedHint":true,"interstitialMinIntervalMs":120000,"interstitialMaxPerDay":12,"interstitialMinGamesThisSession":2,"interstitialMinSessionMs":60000}'::jsonb)
on conflict(id) do update set config = excluded.config || (public.arcade_ad_config.config - 'banners' - 'interstitials' - 'rewarded');
select id, config from public.arcade_ad_config where id = 1;
```
Expected verification row: all 12 boolean keys above (`enabled`, 3 banner, 6 interstitial, 2 rewarded) plus the 4 numeric caps, and no `banners`/`interstitials`/`rewarded` generic keys.

Build env (Codemagic): `EXPO_PUBLIC_ARCADE_ADS_CONFIG_URL=https://<project>.supabase.co/rest/v1/arcade_ad_config?id=eq.1&select=config` and `EXPO_PUBLIC_ARCADE_ADS_CONFIG_KEY=<publishable key>`. Change any placement/cap in Supabase row -> live within 5 min, no build. Remove Ads entitlement overrides all.
