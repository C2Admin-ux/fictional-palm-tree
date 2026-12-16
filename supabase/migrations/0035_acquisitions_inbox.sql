-- 0035: Acquisitions inbox, fast look and offer push.
--
-- Builds on 0031, 0033 and 0034. Adds what it takes for two people to
-- look at every deal that comes in and offer on every one that fits:
--
--   * Where each deal came from (deal_sources): the same property sent
--     by three brokers, or by a broker and the listing digest, is one
--     deal with three sources. acq_find_deals() finds a match by
--     address (or by name and city when there is no address).
--   * Inbox fields on the deal: when we first saw it, when we looked,
--     and a "watch until" date that hides it from the inbox till then.
--   * The highest price that still meets the hurdle (max_price), copied
--     from the current underwriting like year 2 cash-on-cash already is.
--   * LOI terms on an offer, when it was sent, and our LOI defaults
--     (acq_settings 'loi_defaults').
--
-- Same access model as 0031: partner/analyst read and write, viewer
-- read-only, anon nothing. New events go to acq_events. Safe to run twice.

-- ── Address key: one normalized form for matching ────────────
create or replace function acq_address_key(p_address text, p_city text)
returns text language sql immutable parallel safe set search_path = public as $$
  select case when coalesce(trim(p_address), '') = '' then null else
    trim(regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            regexp_replace(
              regexp_replace(
                regexp_replace(
                  regexp_replace(
                    regexp_replace(regexp_replace(lower(p_address), '\m(unit|apt|ste|suite)\M.*$', ''), '[.,#]', ' ', 'g'),
                  '\m(street)\M', 'st', 'g'),
                '\m(avenue)\M', 'ave', 'g'),
              '\m(boulevard)\M', 'blvd', 'g'),
            '\m(drive)\M', 'dr', 'g'),
          '\m(road)\M', 'rd', 'g'),
        '\m(north)\M', 'n', 'g'),
      '\m(south)\M', 's', 'g'),
    '\s+', ' ', 'g'))
    || '|' || coalesce(lower(trim(p_city)), '')
  end
$$;

-- ── Deals: inbox fields ──────────────────────────────────────
alter table deals
  add column if not exists max_price numeric,          -- highest price at the hurdle, from the current underwriting
  add column if not exists first_seen_at timestamptz,
  add column if not exists looked_at timestamptz,      -- first underwriting or decision
  add column if not exists watch_until date;           -- hidden from the inbox until this date

update deals set first_seen_at = created_at where first_seen_at is null;
alter table deals alter column first_seen_at set default now();

do $$ begin
  alter table deals add column address_key text
    generated always as (acq_address_key(address, city)) stored;
exception when duplicate_column then null; end $$;
create index if not exists deals_address_key_idx on deals (address_key) where address_key is not null;

-- Deals already underwritten keep their max price once the trigger below
-- runs on their next save; backfill from the current version now.
update deals d set max_price = nullif(u.outputs->>'max_price_at_hurdle', '')::numeric,
                   looked_at = coalesce(d.looked_at, u.created_at)
  from deal_underwritings u
 where u.deal_id = d.id and u.is_current and d.max_price is null;

-- ── Where a deal came from ───────────────────────────────────
create table if not exists deal_sources (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  source text not null default 'broker_listing'
    check (source in ('broker_listing', 'off_market', 'digest', 'hud_list', 'inbound', 'referral', 'other')),
  broker_id uuid references crm_contacts(id) on delete set null,
  received_at timestamptz not null default now(),
  subject text,
  listing_url text,
  asking_price numeric,                                 -- what this source said, if it said
  external_id text,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now()
);
create unique index if not exists deal_sources_external_id_key on deal_sources (external_id) where external_id is not null;
create index if not exists deal_sources_deal_idx on deal_sources (deal_id, received_at);
create index if not exists deal_sources_broker_idx on deal_sources (broker_id);

-- Every deal that exists today gets one source row, so "who sent it" and
-- broker counts start complete.
insert into deal_sources (deal_id, source, broker_id, received_at, listing_url, asking_price, created_by)
select d.id, d.source, d.broker_id, coalesce(d.first_seen_at, d.created_at), d.listing_url, d.asking_price, d.created_by
  from deals d
 where not exists (select 1 from deal_sources s where s.deal_id = d.id);

create or replace function acq_source_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into acq_events (event_type, deal_id, contact_id, actor_id, payload)
    values ('deal.source_added', new.deal_id, new.broker_id, auth.uid(),
            jsonb_build_object('source_id', new.id, 'source', new.source, 'asking_price', new.asking_price));
  return null;
end $$;
drop trigger if exists trg_deal_sources_after on deal_sources;
create trigger trg_deal_sources_after after insert on deal_sources
  for each row execute function acq_source_after();
revoke execute on function acq_source_after() from public, anon, authenticated;

-- ── Finding a deal we already have ───────────────────────────
-- Security invoker: callers see only what their own role can read.
create or replace function acq_find_deals(p_address text, p_city text, p_name text)
returns table (id uuid, name text, stage text, city text, units integer, asking_price numeric, matched_on text)
language sql stable set search_path = public as $$
  select d.id, d.name, d.stage, d.city, d.units, d.asking_price, 'address'
    from deals d
   where acq_address_key(p_address, p_city) is not null
     and d.address_key = acq_address_key(p_address, p_city)
  union
  select d.id, d.name, d.stage, d.city, d.units, d.asking_price, 'name'
    from deals d
   where coalesce(trim(p_name), '') <> ''
     and lower(trim(d.name)) = lower(trim(p_name))
     and coalesce(lower(trim(d.city)), '') = coalesce(lower(trim(p_city)), '')
  limit 5
$$;
revoke execute on function acq_find_deals(text, text, text) from public, anon;
grant execute on function acq_find_deals(text, text, text) to authenticated, service_role;

-- ── Underwriting copies its max price to the deal ────────────
create or replace function acq_underwriting_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.is_current then
      update deals set year2_coc = null, going_in_cap = null, equity_required = null, max_price = null
       where id = old.deal_id;
    end if;
    return null;
  end if;
  if new.is_current then
    update deals set year2_coc = new.year2_coc, going_in_cap = new.going_in_cap, equity_required = new.equity_required,
                     max_price = nullif(new.outputs->>'max_price_at_hurdle', '')::numeric,
                     looked_at = coalesce(looked_at, now())
      where id = new.deal_id;
  end if;
  if tg_op = 'INSERT' then
    insert into acq_events (event_type, deal_id, actor_id, payload)
      values ('underwriting.saved', new.deal_id, auth.uid(),
              jsonb_build_object('underwriting_id', new.id, 'kind', new.kind, 'year2_coc', new.year2_coc,
                                 'going_in_cap', new.going_in_cap, 'purchase_price', new.purchase_price,
                                 'max_price', nullif(new.outputs->>'max_price_at_hurdle', '')::numeric));
  end if;
  return null;
end $$;
revoke execute on function acq_underwriting_after() from public, anon, authenticated;

-- ── Offers: LOI terms and when it went out ───────────────────
alter table deal_offers
  add column if not exists loi_terms jsonb not null default '{}',
  add column if not exists sent_at timestamptz;

-- Defaults follow the standard C2 LOI (Quimby, Bank Lofts).
insert into acq_settings (key, value) values ('loi_defaults', jsonb_build_object(
  'buyer_entity', 'C2 Capital Partners, LLC',
  'co_buyer_entity', '',
  'earnest_money_pct', 1,         -- % of price, first deposit
  'dd_days', 30,                  -- study period, from the signed PSA
  'financing_days', 45,           -- internal key date only; not in the C2 LOI
  'close_days', 30,               -- closing, days after the study period
  'response_days', 5,             -- countersign deadline, 5:00 PM MT
  'psa_days', 5,                  -- business days for the seller's PSA draft
  'em_days', 3,                   -- business days after the PSA to fund earnest money
  'seller_docs_days', 3,          -- business days after the PSA for Exhibit A items
  'extension_days', 30,           -- one-time closing extension
  'extension_deposit', 0,         -- 0 = same as the earnest money
  'exclusivity', 'through the end of the Study Period',
  'price_round_to', 5000,         -- offer price rounds down to this
  'signer_name', 'Cory Jurasits',
  'signer_title', 'Managing Partner',
  'co_signer_name', '',
  'co_signer_title', '',
  'extra_terms', ''
))
on conflict (key) do nothing;

-- ── Row-level security ───────────────────────────────────────
do $$
declare t text; p record;
begin
  foreach t in array array['deal_sources'] loop
    execute format('alter table public.%I enable row level security', t);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format($f$create policy "members: read" on public.%I for select to authenticated
      using ((select public.current_user_role()) = any (array['partner','analyst','viewer']))$f$, t);
    execute format($f$create policy "editors: insert" on public.%I for insert to authenticated
      with check ((select public.current_user_role()) = any (array['partner','analyst']))$f$, t);
    execute format($f$create policy "editors: update" on public.%I for update to authenticated
      using ((select public.current_user_role()) = any (array['partner','analyst']))
      with check ((select public.current_user_role()) = any (array['partner','analyst']))$f$, t);
    execute format($f$create policy "editors: delete" on public.%I for delete to authenticated
      using ((select public.current_user_role()) = any (array['partner','analyst']))$f$, t);
  end loop;
end $$;

revoke all on public.deal_sources from anon;
