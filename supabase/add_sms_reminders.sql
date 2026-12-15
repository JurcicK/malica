-- SMS opomniki za neprijavljene na malico.

-- Telefonska stevilka v mednarodnem zapisu, npr. +38641123456.
alter table public.users
add column if not exists phone text;

-- Dnevnik poslanih opomnikov, da isti dan nihce ne dobi dveh SMS-ov.
create table if not exists public.sms_reminder_log (
  id bigint generated always as identity primary key,
  service_date date not null,
  user_id uuid not null references public.users(id) on delete cascade,
  meal_period text not null default 'morning' check (meal_period in ('morning', 'afternoon')),
  phone text not null,
  status text not null check (status in ('sent', 'failed')),
  error text,
  created_at timestamptz not null default now(),
  unique (service_date, user_id, meal_period)
);

create index if not exists idx_sms_reminder_log_service_date
on public.sms_reminder_log(service_date);

-- Urnik (Supabase pg_cron + pg_net). Zazeni posebej, ko je opomnik preverjen.
-- pg_cron tece v UTC, zato klicemo ob 7:30 in 8:30 UTC; app sama poslje samo,
-- ko je v Ljubljani ura 9:xx (poleti 7:30 UTC, pozimi 8:30 UTC).
--
-- create extension if not exists pg_cron;
-- create extension if not exists pg_net;
-- select cron.schedule(
--   'malica-sms-reminder',
--   '30 7,8 * * 1-5',
--   $$
--   select net.http_get(
--     url := 'https://<tvoja-domena>.vercel.app/api/reminders',
--     headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>')
--   );
--   $$
-- );
