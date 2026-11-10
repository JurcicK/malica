-- Run once in Supabase SQL Editor. This is the final safeguard for concurrent
-- requests: only one insert/update can check and reserve a weekly date range.
create or replace function public.prevent_weekly_offer_overlap()
returns trigger
language plpgsql
as $$
begin
  perform pg_advisory_xact_lock(7823419);

  if new.starts_on > new.ends_on then
    raise exception 'weekly_offer_invalid_date_range';
  end if;

  if exists (
    select 1
    from public.weekly_offers
    where id is distinct from new.id
      and daterange(starts_on, ends_on, '[]') && daterange(new.starts_on, new.ends_on, '[]')
  ) then
    raise exception 'weekly_offer_overlap';
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_weekly_offer_overlap on public.weekly_offers;

create trigger prevent_weekly_offer_overlap
before insert or update of starts_on, ends_on on public.weekly_offers
for each row
execute function public.prevent_weekly_offer_overlap();
