-- 0033: Acquisitions life cycle.
--
-- Builds on 0031 (apply that first). Adds what it takes to carry a deal
-- from screen to closing and into asset management:
--
--   * Year 2 cash-on-cash on the buy box (default hurdle 6%) and a
--     quick-underwriting record per deal (deal_underwritings), with the
--     current version's headline numbers copied onto the deal.
--   * Underwriting defaults kept as data (acq_settings 'uw_defaults').
--   * Key dates on the deal: PSA, due-diligence end, financing deadline,
--     hard date, closing; earnest money; equity target; closed price.
--   * Investment committee decisions (deal_ic_reviews).
--   * Lender quotes (deal_loan_quotes).
--   * A due-diligence and closing checklist (deal_checklist_items).
--   * acq_hand_off_deal(): turns a closed deal into an asset-management
--     property in one step.
--
-- Every new table follows 0031's model: partner/analyst read and write,
-- viewer read-only, anon nothing. New business events go to acq_events.
-- Idempotent: safe to run twice.

-- ── Buy box: year 2 cash-on-cash hurdle ──────────────────────
do $$ begin
  alter table acq_buy_boxes add column min_year2_coc numeric;  -- percent: 6 means 6%
  update acq_buy_boxes set min_year2_coc = 6;
exception when duplicate_column then null; end $$;

-- ── Settings (underwriting defaults) ─────────────────────────
create table if not exists acq_settings (
  key text primary key,
  value jsonb not null default '{}',
  updated_by uuid,
  updated_at timestamptz not null default now()
);

insert into acq_settings (key, value) values ('uw_defaults', jsonb_build_object(
  'vacancy_pct', 7,             -- vacancy and credit loss, % of gross rent
  'other_income_per_unit', 0,   -- $/unit/month (RUBS, fees, laundry)
  'opex_ratio_pct', 45,         -- used when no opex figure is entered
  'capex_reserve_per_unit', 300,-- $/unit/year, taken before cash flow
  'closing_cost_pct', 2,        -- % of price
  'ltv_pct', 70,
  'rate_pct', 6.25,
  'amort_years', 30,
  'io_years', 0,
  'rent_growth_pct', 3,         -- year 1 to year 2
  'expense_growth_pct', 3
))
on conflict (key) do nothing;

-- ── Deals: life-cycle fields ─────────────────────────────────
alter table deals
  add column if not exists year2_coc numeric,          -- from the current underwriting, percent
  add column if not exists going_in_cap numeric,       -- percent
  add column if not exists equity_required numeric,    -- from the current underwriting
  add column if not exists equity_target numeric,      -- what we're raising (defaults to equity_required in the app)
  add column if not exists psa_date date,
  add column if not exists dd_end_date date,
  add column if not exists financing_deadline date,
  add column if not exists hard_date date,             -- earnest money goes hard
  add column if not exists closing_date date,
  add column if not exists earnest_money numeric,
  add column if not exists closed_price numeric;

-- ── Underwriting versions ────────────────────────────────────
create table if not exists deal_underwritings (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  kind text not null default 'quick' check (kind in ('quick', 'full', 'ic', 'broker')),
  label text,
  inputs jsonb not null default '{}',
  outputs jsonb not null default '{}',
  purchase_price numeric,
  noi_y1 numeric,
  noi_y2 numeric,
  year2_coc numeric,
  going_in_cap numeric,
  dscr numeric,
  equity_required numeric,
  irr numeric,
  equity_multiple numeric,
  model_url text,
  is_current boolean not null default true,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists deal_underwritings_deal_idx on deal_underwritings (deal_id, created_at desc);
create unique index if not exists deal_underwritings_current_key on deal_underwritings (deal_id) where is_current;

-- ── Investment committee ─────────────────────────────────────
create table if not exists deal_ic_reviews (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  review_date date not null default current_date,
  decision text not null check (decision in ('approved', 'approved_with_conditions', 'revise', 'declined')),
  max_price numeric,
  conditions text,
  memo_url text,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists deal_ic_reviews_deal_idx on deal_ic_reviews (deal_id, review_date desc);

-- ── Lender quotes ────────────────────────────────────────────
create table if not exists deal_loan_quotes (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  lender_contact_id uuid references crm_contacts(id) on delete set null,
  lender_name text,
  loan_type text not null default 'bank'
    check (loan_type in ('agency', 'bank', 'credit_union', 'life_co', 'debt_fund', 'bridge', 'seller', 'other')),
  loan_amount numeric,
  ltv_pct numeric,
  rate_pct numeric,
  rate_type text check (rate_type is null or rate_type in ('fixed', 'floating')),
  io_months integer,
  amort_years integer,
  term_years integer,
  dscr_min numeric,
  fees_pct numeric,
  prepay text,
  recourse text,
  status text not null default 'indicative'
    check (status in ('indicative', 'term_sheet', 'selected', 'declined')),
  quoted_on date not null default current_date,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (lender_contact_id is not null or lender_name is not null)
);
create index if not exists deal_loan_quotes_deal_idx on deal_loan_quotes (deal_id);

-- ── Due-diligence and closing checklist ──────────────────────
create table if not exists deal_checklist_items (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  category text not null default 'dd'
    check (category in ('dd', 'financing', 'legal', 'equity', 'closing', 'handoff', 'other')),
  title text not null,
  due_date date,
  owner_id uuid,
  done_at timestamptz,
  done_by uuid,
  notes text,
  sort_order integer not null default 0,
  template_key text,      -- set for items added from the standard list, so it's added once
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists deal_checklist_deal_idx on deal_checklist_items (deal_id, sort_order);
create index if not exists deal_checklist_open_due_idx on deal_checklist_items (due_date) where done_at is null;
create unique index if not exists deal_checklist_template_key on deal_checklist_items (deal_id, template_key)
  where template_key is not null;

-- ── Triggers ─────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['acq_settings', 'deal_underwritings', 'deal_ic_reviews', 'deal_loan_quotes', 'deal_checklist_items'] loop
    execute format('drop trigger if exists trg_%s_updated on public.%I', t, t);
    execute format('create trigger trg_%s_updated before update on public.%I
      for each row execute function acq_touch_updated_at()', t, t);
  end loop;
end $$;

-- Underwriting: one current version per deal; its headline numbers
-- live on the deal so the board, the screen and automations read them.
create or replace function acq_underwriting_before()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
  end if;
  if new.is_current and (tg_op = 'INSERT' or not old.is_current) then
    update deal_underwritings set is_current = false
      where deal_id = new.deal_id and is_current and id <> new.id;
  end if;
  return new;
end $$;

drop trigger if exists trg_deal_underwritings_before on deal_underwritings;
create trigger trg_deal_underwritings_before before insert or update of is_current on deal_underwritings
  for each row execute function acq_underwriting_before();

create or replace function acq_underwriting_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.is_current then
      update deals set year2_coc = null, going_in_cap = null, equity_required = null where id = old.deal_id;
    end if;
    return null;
  end if;
  if new.is_current then
    update deals set year2_coc = new.year2_coc, going_in_cap = new.going_in_cap, equity_required = new.equity_required
      where id = new.deal_id;
  end if;
  if tg_op = 'INSERT' then
    insert into acq_events (event_type, deal_id, actor_id, payload)
      values ('underwriting.saved', new.deal_id, auth.uid(),
              jsonb_build_object('underwriting_id', new.id, 'kind', new.kind, 'year2_coc', new.year2_coc,
                                 'going_in_cap', new.going_in_cap, 'purchase_price', new.purchase_price));
  end if;
  return null;
end $$;

drop trigger if exists trg_deal_underwritings_after on deal_underwritings;
create trigger trg_deal_underwritings_after after insert or update or delete on deal_underwritings
  for each row execute function acq_underwriting_after();

create or replace function acq_ic_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.decision is distinct from old.decision then
    insert into acq_events (event_type, deal_id, actor_id, payload)
      values ('ic.decided', new.deal_id, auth.uid(),
              jsonb_build_object('review_id', new.id, 'decision', new.decision, 'max_price', new.max_price));
  end if;
  return null;
end $$;

drop trigger if exists trg_deal_ic_reviews_after on deal_ic_reviews;
create trigger trg_deal_ic_reviews_after after insert or update of decision on deal_ic_reviews
  for each row execute function acq_ic_after();

create or replace function acq_loan_quote_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into acq_events (event_type, deal_id, contact_id, actor_id, payload)
      values ('loan_quote.added', new.deal_id, new.lender_contact_id, auth.uid(),
              jsonb_build_object('quote_id', new.id, 'loan_type', new.loan_type, 'loan_amount', new.loan_amount,
                                 'rate_pct', new.rate_pct, 'status', new.status));
  elsif new.status is distinct from old.status then
    insert into acq_events (event_type, deal_id, contact_id, actor_id, payload)
      values ('loan_quote.status_changed', new.deal_id, new.lender_contact_id, auth.uid(),
              jsonb_build_object('quote_id', new.id, 'from', old.status, 'to', new.status));
  end if;
  return null;
end $$;

drop trigger if exists trg_deal_loan_quotes_after on deal_loan_quotes;
create trigger trg_deal_loan_quotes_after after insert or update of status on deal_loan_quotes
  for each row execute function acq_loan_quote_after();

create or replace function acq_checklist_before()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
  end if;
  if new.done_at is not null and (tg_op = 'INSERT' or old.done_at is null) then
    new.done_by := coalesce(new.done_by, auth.uid());
  elsif new.done_at is null then
    new.done_by := null;
  end if;
  return new;
end $$;

drop trigger if exists trg_deal_checklist_before on deal_checklist_items;
create trigger trg_deal_checklist_before before insert or update on deal_checklist_items
  for each row execute function acq_checklist_before();

create or replace function acq_checklist_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.done_at is not null and (tg_op = 'INSERT' or old.done_at is null) then
    insert into acq_events (event_type, deal_id, actor_id, payload)
      values ('checklist.completed', new.deal_id, auth.uid(),
              jsonb_build_object('item_id', new.id, 'category', new.category, 'title', new.title,
                                 'template_key', new.template_key));
  end if;
  return null;
end $$;

drop trigger if exists trg_deal_checklist_after on deal_checklist_items;
create trigger trg_deal_checklist_after after insert or update of done_at on deal_checklist_items
  for each row execute function acq_checklist_after();

-- Key dates moving is worth an event: automations remind off these.
create or replace function acq_deal_dates_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.psa_date, new.dd_end_date, new.financing_deadline, new.hard_date, new.closing_date)
     is distinct from (old.psa_date, old.dd_end_date, old.financing_deadline, old.hard_date, old.closing_date) then
    insert into acq_events (event_type, deal_id, contact_id, actor_id, payload)
      values ('deal.dates_changed', new.id, new.broker_id, auth.uid(), jsonb_build_object(
        'psa_date', new.psa_date, 'dd_end_date', new.dd_end_date, 'financing_deadline', new.financing_deadline,
        'hard_date', new.hard_date, 'closing_date', new.closing_date));
  end if;
  return null;
end $$;

drop trigger if exists trg_deals_dates_after on deals;
create trigger trg_deals_dates_after after update of psa_date, dd_end_date, financing_deadline, hard_date, closing_date on deals
  for each row execute function acq_deal_dates_after();

revoke execute on function acq_underwriting_before() from public, anon, authenticated;
revoke execute on function acq_underwriting_after() from public, anon, authenticated;
revoke execute on function acq_ic_after() from public, anon, authenticated;
revoke execute on function acq_loan_quote_after() from public, anon, authenticated;
revoke execute on function acq_checklist_before() from public, anon, authenticated;
revoke execute on function acq_checklist_after() from public, anon, authenticated;
revoke execute on function acq_deal_dates_after() from public, anon, authenticated;

-- ── Hand-off to asset management ─────────────────────────────
-- Adds the closed deal as an active property and links the two. Runs
-- as the caller, so the properties write policy (partner/analyst)
-- decides who can do it. Refuses deals that aren't closed or were
-- already handed off.
create or replace function acq_hand_off_deal(p_deal_id uuid)
returns uuid language plpgsql security invoker set search_path = public as $$
declare d deals%rowtype; pid uuid;
begin
  select * into d from deals where id = p_deal_id for update;
  if not found then raise exception 'Deal not found' using errcode = 'P0002'; end if;
  if d.stage <> 'closed' then raise exception 'Only closed deals can be handed off' using errcode = '22023'; end if;
  if d.property_id is not null then return d.property_id; end if;

  insert into properties (name, address, city, state, zip, units_total, year_built, acquisition_date, status, notes)
  values (d.name, d.address, d.city, d.state, d.zip, d.units, d.year_built,
          coalesce(d.closing_date, current_date), 'active', 'Added from Acquisitions')
  returning id into pid;

  update deals set property_id = pid where id = d.id;
  insert into acq_events (event_type, deal_id, actor_id, payload)
    values ('deal.handed_off', d.id, auth.uid(), jsonb_build_object('property_id', pid));
  return pid;
end $$;

revoke execute on function acq_hand_off_deal(uuid) from public, anon;
grant execute on function acq_hand_off_deal(uuid) to authenticated;

-- ── Row-level security ───────────────────────────────────────
do $$
declare t text; p record;
begin
  foreach t in array array['acq_settings', 'deal_underwritings', 'deal_ic_reviews', 'deal_loan_quotes', 'deal_checklist_items'] loop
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

revoke all on public.acq_settings, public.deal_underwritings, public.deal_ic_reviews,
  public.deal_loan_quotes, public.deal_checklist_items from anon;
