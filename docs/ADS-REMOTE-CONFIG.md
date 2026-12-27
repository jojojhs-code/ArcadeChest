# Arcade ads remote config (on-air, no new build)

Like Maya: Supabase `public.arcade_ad_config` id=1, `config jsonb`, public read RLS, fetched launch + every 5 min, cached, defaults offline. Separate from Maya `ad_config`.

SQL (browser/parent run in Supabase SQL editor, Maya project or separate):
```sql
create table if not exists public.arcade_ad_config (id int primary key, config jsonb not null);
alter table public.arcade_ad_config enable row level security;
create policy "public read arcade ad config" on public.arcade_ad_config for select using (true);
insert into public.arcade_ad_config(id,config) values (1, '{"enabled":true,"bannerHub":true,"bannerResults":true,"bannerBottom":true,"interstitialBetweenGames":true,"interstitialRetry":true,"interstitialNextLevel":true,"interstitialPowers":true,"interstitialSwapGame":true,"interstitialEnterGame":true,"rewardedHints":true,"rewardedHint":true,"interstitialMinIntervalMs":120000,"interstitialMaxPerDay":12,"interstitialMinGamesThisSession":2,"interstitialMinSessionMs":60000}'::jsonb) on conflict(id) do update set config=excluded.config;
```
Build env (Codemagic): `EXPO_PUBLIC_ARCADE_ADS_CONFIG_URL=https://<project>.supabase.co/rest/v1/arcade_ad_config?id=eq.1&select=config` and `EXPO_PUBLIC_ARCADE_ADS_CONFIG_KEY=<publishable key>`. Change any placement/cap in Supabase row -> live within 5 min, no build. Remove Ads entitlement overrides all.
