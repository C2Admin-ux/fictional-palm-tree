-- Acquisitions module (2026-12-16, Nick's ask): a second mode in C2Admin
-- for sourcing and pursuing deals — a CRM for brokers, investors, equity
-- partners, lenders and the firms they work at; deal pipeline, bid log,
-- buy-box screen — and an event outbox that automations build on.
--
-- Capital-side contacts (types investor / equity_partner) are partner and
-- analyst only: the viewer role can't read them, their activity, or their
-- deal commitments. Everything else follows the 0030 model.
--
-- Numbered 0031 to sit after the review-thread migrations 0028-0030
-- (permissions), which live outside the repo. Policies here follow the
-- 0030 model either way: partner/analyst read+write, viewer read-only,
-- anyone else nothing. If 0030 runs later it rewrites them identically.
--
-- `deals` and `underwriting_models` already existed as empty stubs
-- (0 rows, unused by the app); `deals` is extended in place.
-- Idempotent where practical: run once in the Supabase SQL editor.

-- ── CRM: organizations and contacts ─────────────────────────
-- One model for everyone we deal with. A contact can carry several
-- types (a broker who also invests), and belongs to at most one
-- organization (brokerage, fund, family office, lender…).
create table if not exists crm_organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null default 'other'
    check (kind in ('brokerage', 'investment_firm', 'family_office', 'institution', 'lender', 'law_firm', 'property_manager', 'other')),
  website text,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists crm_organizations_name_key on crm_organizations (lower(name));

create table if not exists crm_contacts (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  organization_id uuid references crm_organizations(id) on delete set null,
  title text,
  email text,
  phone text,
  types text[] not null default '{}'
    check (types <@ array['broker', 'investor', 'equity_partner', 'lender', 'seller', 'attorney', 'vendor', 'other']::text[]),
  markets text[] not null default '{}',
  relationship text not null default 'new'
    check (relationship in ('new', 'warm', 'active', 'cold')),
  on_buyer_list boolean not null default false,
  notes text,
  last_contact_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One contact per email address (case-insensitive) so ingest can match.
create unique index if not exists crm_contacts_email_key on crm_contacts (lower(email)) where email is not null;
create index if not exists crm_contacts_org_idx on crm_contacts (organization_id);
create index if not exists crm_contacts_types_idx on crm_contacts using gin (types);

-- ── Deals (extend the stub) ──────────────────────────────────
alter table deals drop column if exists status;
alter table deals
  add column if not exists stage text not null default 'new',
  add column if not exists address text,
  add column if not exists city text,
  add column if not exists state text,
  add column if not exists zip text,
  add column if not exists market text,
  add column if not exists units integer,
  add column if not exists year_built integer,
  add column if not exists asking_price numeric,
  add column if not exists town_population integer,
  add column if not exists source text not null default 'broker_listing',
  add column if not exists listing_url text,
  add column if not exists broker_id uuid references crm_contacts(id) on delete set null,  -- listing broker
  add column if not exists owner_id uuid,
  add column if not exists next_step text,
  add column if not exists next_step_date date,
  add column if not exists offers_due_date date,
  add column if not exists pass_reason text,
  add column if not exists pass_note text,
  add column if not exists buy_box_fit text not null default 'unknown',
  add column if not exists screen jsonb,
  add column if not exists property_id uuid references properties(id) on delete set null,
  add column if not exists external_id text,
  add column if not exists notes text,
  add column if not exists stage_changed_at timestamptz not null default now(),
  add column if not exists last_activity_at timestamptz,
  add column if not exists created_by uuid,
  add column if not exists updated_at timestamptz not null default now();

do $$ begin
  alter table deals add column price_per_unit numeric
    generated always as (case when units > 0 then round(asking_price / units) end) stored;
exception when duplicate_column then null; end $$;

alter table deals drop constraint if exists deals_stage_check;
alter table deals add constraint deals_stage_check check (stage in
  ('new', 'screening', 'underwriting', 'offer', 'under_contract', 'closed', 'passed', 'lost'));
alter table deals drop constraint if exists deals_source_check;
alter table deals add constraint deals_source_check check (source in
  ('broker_listing', 'off_market', 'digest', 'hud_list', 'inbound', 'referral', 'other'));
alter table deals drop constraint if exists deals_buy_box_fit_check;
alter table deals add constraint deals_buy_box_fit_check check (buy_box_fit in ('fit', 'near', 'miss', 'unknown'));
alter table deals drop constraint if exists deals_pass_reason_check;
alter table deals add constraint deals_pass_reason_check check (pass_reason is null or pass_reason in
  ('price', 'market', 'size', 'condition', 'financials', 'competition', 'timing', 'seller', 'structure', 'other'));

create unique index if not exists deals_external_id_key on deals (external_id) where external_id is not null;
create index if not exists deals_stage_idx on deals (stage);
create index if not exists deals_broker_id_idx on deals (broker_id);

-- ── Stage history (trigger-written) ──────────────────────────
create table if not exists deal_stage_history (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  from_stage text,
  to_stage text not null,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index if not exists deal_stage_history_deal_idx on deal_stage_history (deal_id, changed_at);

-- ── People on a deal (equity, lenders, sellers, extra brokers) ─
create table if not exists deal_contacts (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  contact_id uuid not null references crm_contacts(id) on delete cascade,
  role text not null default 'other'
    check (role in ('listing_broker', 'buyer_broker', 'seller', 'equity_partner', 'investor', 'lender', 'attorney', 'other')),
  commitment numeric,
  commitment_status text
    check (commitment_status is null or commitment_status in ('interested', 'soft_circled', 'committed', 'funded', 'declined')),
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (deal_id, contact_id, role)
);
create index if not exists deal_contacts_contact_idx on deal_contacts (contact_id);

-- ── Activity log (emails, calls, meetings, notes) ────────────
create table if not exists crm_activities (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid references deals(id) on delete cascade,
  contact_id uuid references crm_contacts(id) on delete set null,
  kind text not null default 'note'
    check (kind in ('email', 'call', 'meeting', 'tour', 'text', 'note', 'om_received', 'loi_sent')),
  direction text check (direction is null or direction in ('in', 'out')),
  occurred_at timestamptz not null default now(),
  subject text,
  body text,
  source text not null default 'manual'
    check (source in ('manual', 'gmail', 'calendar', 'digest', 'automation')),
  external_id text,
  created_by uuid,
  created_at timestamptz not null default now(),
  check (deal_id is not null or contact_id is not null)
);
create unique index if not exists crm_activities_external_id_key on crm_activities (external_id) where external_id is not null;
create index if not exists crm_activities_deal_idx on crm_activities (deal_id, occurred_at desc);
create index if not exists crm_activities_contact_idx on crm_activities (contact_id, occurred_at desc);

-- ── Bid log ──────────────────────────────────────────────────
create table if not exists deal_offers (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  offer_date date not null default current_date,
  price numeric not null,
  earnest_money numeric,
  dd_days integer,
  close_days integer,
  terms text,
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'countered', 'accepted', 'rejected', 'withdrawn')),
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists deal_offers_deal_idx on deal_offers (deal_id, offer_date desc);

-- ── Buy box (screen criteria as data) ────────────────────────
create table if not exists acq_buy_boxes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  markets text[] not null default '{}',
  states text[] not null default '{}',
  min_units integer,
  max_price_per_unit numeric,
  min_town_population integer,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into acq_buy_boxes (name, markets, states, min_units, max_price_per_unit, min_town_population, notes)
select * from (values
  ('Core markets',
   array['Casper','Cheyenne','Denver','Colorado Springs','Loveland','Fort Collins','Greeley','Bozeman','Idaho Falls'],
   array[]::text[], 35, 100000::numeric, null::integer,
   '35+ units, roughly under $100k/door, in the nine target markets.'),
  ('Wyoming towns',
   array[]::text[], array['WY'], 35, 65000::numeric, 5000,
   'Any Wyoming town of 5,000+ people, 35+ units, under $65k/door.')
) v(name, markets, states, min_units, max_price_per_unit, min_town_population, notes)
where not exists (select 1 from acq_buy_boxes);

-- ── Event outbox (what automations read) ─────────────────────
-- One row per business event, written by triggers so it fires no
-- matter which screen, API route or script made the change. An
-- automation claims rows where processed_at is null and stamps them.
create table if not exists acq_events (
  id bigint generated always as identity primary key,
  event_type text not null,
  deal_id uuid references deals(id) on delete cascade,
  contact_id uuid references crm_contacts(id) on delete set null,
  payload jsonb not null default '{}',
  actor_id uuid,
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  processed_by text
);
create index if not exists acq_events_unprocessed_idx on acq_events (created_at) where processed_at is null;
create index if not exists acq_events_deal_idx on acq_events (deal_id);

-- ── Triggers ─────────────────────────────────────────────────
create or replace function acq_touch_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['crm_organizations', 'crm_contacts', 'deal_contacts', 'deal_offers', 'acq_buy_boxes'] loop
    execute format('drop trigger if exists trg_%s_updated on public.%I', t, t);
    execute format('create trigger trg_%s_updated before update on public.%I
      for each row execute function acq_touch_updated_at()', t, t);
  end loop;
end $$;

create or replace function acq_deal_before()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.stage_changed_at := now();
    new.created_by := coalesce(new.created_by, auth.uid());
  elsif new.stage is distinct from old.stage then
    new.stage_changed_at := now();
  end if;
  return new;
end $$;

drop trigger if exists trg_deals_before on deals;
create trigger trg_deals_before before insert or update on deals
  for each row execute function acq_deal_before();

create or replace function acq_deal_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into deal_stage_history (deal_id, from_stage, to_stage, changed_by)
      values (new.id, null, new.stage, auth.uid());
    insert into acq_events (event_type, deal_id, contact_id, actor_id, payload)
      values ('deal.created', new.id, new.broker_id, auth.uid(),
              jsonb_build_object('stage', new.stage, 'source', new.source, 'buy_box_fit', new.buy_box_fit));
  elsif new.stage is distinct from old.stage then
    insert into deal_stage_history (deal_id, from_stage, to_stage, changed_by)
      values (new.id, old.stage, new.stage, auth.uid());
    insert into acq_events (event_type, deal_id, contact_id, actor_id, payload)
      values (case when new.stage = 'passed' then 'deal.passed' else 'deal.stage_changed' end,
              new.id, new.broker_id, auth.uid(),
              jsonb_build_object('from', old.stage, 'to', new.stage, 'pass_reason', new.pass_reason));
  end if;
  return null;
end $$;

drop trigger if exists trg_deals_after on deals;
create trigger trg_deals_after after insert or update of stage on deals
  for each row execute function acq_deal_after();

create or replace function acq_contact_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into acq_events (event_type, contact_id, actor_id, payload)
    values ('contact.created', new.id, coalesce(new.created_by, auth.uid()), jsonb_build_object('types', new.types));
  return null;
end $$;

drop trigger if exists trg_crm_contacts_after on crm_contacts;
create trigger trg_crm_contacts_after after insert on crm_contacts
  for each row execute function acq_contact_after();

create or replace function acq_activity_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.contact_id is not null then
    update crm_contacts set last_contact_at = greatest(coalesce(last_contact_at, new.occurred_at), new.occurred_at)
      where id = new.contact_id;
  end if;
  if new.deal_id is not null then
    update deals set last_activity_at = greatest(coalesce(last_activity_at, new.occurred_at), new.occurred_at)
      where id = new.deal_id;
  end if;
  insert into acq_events (event_type, deal_id, contact_id, actor_id, payload)
    values ('activity.logged', new.deal_id, new.contact_id, coalesce(new.created_by, auth.uid()),
            jsonb_build_object('activity_id', new.id, 'kind', new.kind, 'direction', new.direction, 'source', new.source));
  return null;
end $$;

drop trigger if exists trg_crm_activities_after on crm_activities;
create trigger trg_crm_activities_after after insert on crm_activities
  for each row execute function acq_activity_after();

create or replace function acq_deal_contact_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into acq_events (event_type, deal_id, contact_id, actor_id, payload)
      values ('deal_contact.added', new.deal_id, new.contact_id, auth.uid(),
              jsonb_build_object('role', new.role, 'commitment', new.commitment, 'commitment_status', new.commitment_status));
  elsif new.commitment is distinct from old.commitment or new.commitment_status is distinct from old.commitment_status then
    insert into acq_events (event_type, deal_id, contact_id, actor_id, payload)
      values ('commitment.changed', new.deal_id, new.contact_id, auth.uid(),
              jsonb_build_object('role', new.role, 'from', old.commitment, 'to', new.commitment,
                                 'from_status', old.commitment_status, 'to_status', new.commitment_status));
  end if;
  return null;
end $$;

drop trigger if exists trg_deal_contacts_after on deal_contacts;
create trigger trg_deal_contacts_after after insert or update on deal_contacts
  for each row execute function acq_deal_contact_after();

create or replace function acq_offer_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into acq_events (event_type, deal_id, actor_id, payload)
      values ('offer.created', new.deal_id, auth.uid(),
              jsonb_build_object('offer_id', new.id, 'price', new.price, 'status', new.status));
  elsif new.status is distinct from old.status then
    insert into acq_events (event_type, deal_id, actor_id, payload)
      values ('offer.status_changed', new.deal_id, auth.uid(),
              jsonb_build_object('offer_id', new.id, 'price', new.price, 'from', old.status, 'to', new.status));
  end if;
  return null;
end $$;

drop trigger if exists trg_deal_offers_after on deal_offers;
create trigger trg_deal_offers_after after insert or update of status on deal_offers
  for each row execute function acq_offer_after();

-- Deleting a contact: activity logged only against them (no deal) goes
-- with them; activity on a deal stays and just loses the contact link.
create or replace function acq_contact_before_delete()
returns trigger language plpgsql set search_path = public as $$
begin
  delete from crm_activities where contact_id = old.id and deal_id is null;
  return old;
end $$;
drop trigger if exists trg_crm_contacts_before_delete on crm_contacts;
create trigger trg_crm_contacts_before_delete before delete on crm_contacts
  for each row execute function acq_contact_before_delete();

-- Trigger functions are never meant to be called over the API.
revoke execute on function acq_touch_updated_at() from public, anon, authenticated;
revoke execute on function acq_deal_before() from public, anon, authenticated;
revoke execute on function acq_deal_after() from public, anon, authenticated;
revoke execute on function acq_contact_after() from public, anon, authenticated;
revoke execute on function acq_activity_after() from public, anon, authenticated;
revoke execute on function acq_deal_contact_after() from public, anon, authenticated;
revoke execute on function acq_offer_after() from public, anon, authenticated;
revoke execute on function acq_contact_before_delete() from public, anon, authenticated;

-- ── Row-level security ───────────────────────────────────────
-- 0030 model: partner/analyst read+write, viewer read-only, anyone
-- else nothing. Writes are the same on every table.
do $$
declare t text; p record;
begin
  foreach t in array array['deals', 'crm_organizations', 'crm_contacts', 'deal_contacts', 'deal_stage_history',
                           'crm_activities', 'deal_offers', 'acq_buy_boxes', 'acq_events'] loop
    execute format('alter table public.%I enable row level security', t);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format($f$create policy "editors: insert" on public.%I for insert to authenticated
      with check ((select public.current_user_role()) = any (array['partner','analyst']))$f$, t);
    execute format($f$create policy "editors: update" on public.%I for update to authenticated
      using ((select public.current_user_role()) = any (array['partner','analyst']))
      with check ((select public.current_user_role()) = any (array['partner','analyst']))$f$, t);
    execute format($f$create policy "editors: delete" on public.%I for delete to authenticated
      using ((select public.current_user_role()) = any (array['partner','analyst']))$f$, t);
  end loop;

  -- Plain read for everyone with a role.
  foreach t in array array['deals', 'crm_organizations', 'deal_stage_history', 'deal_offers', 'acq_buy_boxes'] loop
    execute format($f$create policy "members: read" on public.%I for select to authenticated
      using ((select public.current_user_role()) = any (array['partner','analyst','viewer']))$f$, t);
  end loop;
end $$;

-- Capital-side contacts (investors, equity partners) are hidden from
-- viewers. Activity and deal links follow their contact: the subquery
-- runs under the same policy, so a viewer sees only rows whose contact
-- they can see.
create policy "members: read" on public.crm_contacts for select to authenticated
  using ((select public.current_user_role()) = any (array['partner','analyst'])
         or ((select public.current_user_role()) = 'viewer'
             and not (types && array['investor','equity_partner']::text[])));

create policy "members: read" on public.crm_activities for select to authenticated
  using ((select public.current_user_role()) = any (array['partner','analyst'])
         or ((select public.current_user_role()) = 'viewer'
             and (contact_id is null or exists (select 1 from public.crm_contacts c where c.id = contact_id))));

create policy "members: read" on public.deal_contacts for select to authenticated
  using ((select public.current_user_role()) = any (array['partner','analyst'])
         or ((select public.current_user_role()) = 'viewer'
             and role not in ('investor','equity_partner')
             and exists (select 1 from public.crm_contacts c where c.id = contact_id)));

-- The outbox carries payloads for every event, commitments included,
-- so only editors read it (automations use the service role).
create policy "editors: read" on public.acq_events for select to authenticated
  using ((select public.current_user_role()) = any (array['partner','analyst']));

revoke all on public.deals, public.crm_organizations, public.crm_contacts, public.deal_contacts,
  public.deal_stage_history, public.crm_activities, public.deal_offers, public.acq_buy_boxes,
  public.acq_events from anon;
