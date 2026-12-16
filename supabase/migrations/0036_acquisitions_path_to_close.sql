-- 0036: Acquisitions, full underwrite before any offer, and the path to close.
--
-- Builds on 0031 through 0035. Nick's flow (Dec 16, 2026):
--
--   fit or near fit  ->  full underwrite (a person refines it; a template
--   drafted from the OM, rent roll and T12 is only a starting point)
--   ->  LOI from the standard C2 LOI, downloaded as Word, proofed and
--   sent by hand  ->  if accepted, the acquisition workflow (SOP) with
--   tasks, contacts, the seller document request list, broker questions,
--   deposits and pursuit costs, all on the deal page.
--
-- Also: reach-out cadence per broker and investor, and Gmail-logged
-- activity (read only; the app never sends mail).
--
-- Same access model as 0031: partner/analyst read and write, viewer
-- read-only, anon nothing. Safe to run twice.

-- ── Reach-out cadence ────────────────────────────────────────
-- Days between touches for one contact. Null = the default for the
-- contact's type, kept in acq_settings 'cadence_defaults'.
alter table crm_contacts
  add column if not exists cadence_days integer;
do $$ begin
  alter table crm_contacts add constraint crm_contacts_cadence_days_check
    check (cadence_days is null or cadence_days between 1 and 730);
exception when duplicate_object then null; end $$;

insert into acq_settings (key, value) values ('cadence_defaults', jsonb_build_object(
  'broker', 30,
  'investor', 60,
  'equity_partner', 45,
  'lender', 90
))
on conflict (key) do nothing;

-- ── Underwriting review ──────────────────────────────────────
-- A full underwrite drafted from documents starts as a draft. It is
-- never the deal's current numbers, and never clears the way to an LOI,
-- until a person has refined it and marked it reviewed.
alter table deal_underwritings
  add column if not exists status text not null default 'reviewed',
  add column if not exists source text not null default 'manual',
  add column if not exists reviewed_by uuid,
  add column if not exists reviewed_at timestamptz;
do $$ begin
  alter table deal_underwritings add constraint deal_underwritings_status_check
    check (status in ('draft', 'reviewed'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table deal_underwritings add constraint deal_underwritings_source_check
    check (source in ('manual', 'documents'));
exception when duplicate_object then null; end $$;

create or replace function acq_underwriting_before()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
  end if;
  -- A draft is never current.
  if new.status = 'draft' then
    new.is_current := false;
    new.reviewed_at := null;
    new.reviewed_by := null;
  elsif tg_op = 'UPDATE' and old.status = 'draft' and new.status = 'reviewed' then
    new.reviewed_at := coalesce(new.reviewed_at, now());
    new.reviewed_by := coalesce(new.reviewed_by, auth.uid());
  end if;
  if new.is_current and (tg_op = 'INSERT' or not old.is_current) then
    update deal_underwritings set is_current = false
      where deal_id = new.deal_id and is_current and id <> new.id;
  end if;
  return new;
end $$;

drop trigger if exists trg_deal_underwritings_before on deal_underwritings;
create trigger trg_deal_underwritings_before before insert or update of is_current, status on deal_underwritings
  for each row execute function acq_underwriting_before();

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
              jsonb_build_object('underwriting_id', new.id, 'kind', new.kind, 'status', new.status,
                                 'source', new.source, 'year2_coc', new.year2_coc,
                                 'going_in_cap', new.going_in_cap, 'purchase_price', new.purchase_price,
                                 'max_price', nullif(new.outputs->>'max_price_at_hurdle', '')::numeric));
  elsif tg_op = 'UPDATE' and old.status = 'draft' and new.status = 'reviewed' then
    insert into acq_events (event_type, deal_id, actor_id, payload)
      values ('underwriting.reviewed', new.deal_id, auth.uid(),
              jsonb_build_object('underwriting_id', new.id, 'kind', new.kind, 'year2_coc', new.year2_coc,
                                 'purchase_price', new.purchase_price));
  end if;
  return null;
end $$;
revoke execute on function acq_underwriting_after() from public, anon, authenticated;

drop trigger if exists trg_deal_underwritings_after on deal_underwritings;
create trigger trg_deal_underwritings_after after insert or update or delete on deal_underwritings
  for each row execute function acq_underwriting_after();

-- True once the deal has a reviewed full or IC underwrite, which is
-- what an LOI waits on. Security invoker.
create or replace function acq_ready_for_loi(p_deal uuid)
returns boolean language sql stable set search_path = public as $$
  select exists (
    select 1 from deal_underwritings u
     where u.deal_id = p_deal and u.kind in ('full', 'ic') and u.status = 'reviewed'
  )
$$;
revoke execute on function acq_ready_for_loi(uuid) from public, anon;
grant execute on function acq_ready_for_loi(uuid) to authenticated, service_role;

-- ── Path to close: the checklist becomes the SOP ─────────────
alter table deal_checklist_items
  add column if not exists phase text,
  add column if not exists section text,
  add column if not exists status text not null default 'open',
  add column if not exists contact_id uuid references crm_contacts(id) on delete set null,
  add column if not exists vendor text,
  add column if not exists cost numeric,
  add column if not exists needs_vendor boolean not null default false;
do $$ begin
  alter table deal_checklist_items add constraint deal_checklist_items_phase_check
    check (phase is null or phase in ('pre_psa', 'dd_physical', 'dd_financial', 'closing', 'post_close'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table deal_checklist_items add constraint deal_checklist_items_status_check
    check (status in ('open', 'in_progress', 'blocked', 'done', 'na'));
exception when duplicate_object then null; end $$;
update deal_checklist_items set status = 'done' where done_at is not null and status = 'open';
create index if not exists deal_checklist_contact_idx on deal_checklist_items (contact_id) where contact_id is not null;

-- Keep status and done_at in step, whichever one the app changed.
create or replace function acq_checklist_status()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.done_at is not null and new.status in ('open', 'in_progress', 'blocked') then new.status := 'done'; end if;
    if new.status in ('done', 'na') and new.done_at is null then
      new.done_at := now(); new.done_by := coalesce(new.done_by, auth.uid());
    end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    if new.status in ('done', 'na') then
      new.done_at := coalesce(new.done_at, now()); new.done_by := coalesce(new.done_by, auth.uid());
    else
      new.done_at := null; new.done_by := null;
    end if;
  elsif new.done_at is distinct from old.done_at then
    if new.done_at is not null and new.status not in ('done', 'na') then new.status := 'done';
    elsif new.done_at is null and new.status in ('done', 'na') then new.status := 'open';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_deal_checklist_status on deal_checklist_items;
create trigger trg_deal_checklist_status before insert or update on deal_checklist_items
  for each row execute function acq_checklist_status();

-- Transaction parties on the deal (title, escrow, attorneys, inspectors).
alter table deal_contacts drop constraint if exists deal_contacts_role_check;
alter table deal_contacts add constraint deal_contacts_role_check check (role in (
  'listing_broker', 'buyer_broker', 'seller', 'equity_partner', 'investor', 'lender', 'attorney',
  'buyer_attorney', 'seller_attorney', 'lender_attorney', 'title', 'escrow', 'insurance',
  'property_manager', 'inspector', 'appraiser', 'surveyor', 'environmental', 'tax', 'other'));

-- ── Seller document requests (Exhibit A): the chase list ─────
create table if not exists deal_requests (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  grp text not null default 'general'
    check (grp in ('title_legal', 'operations', 'physical', 'general')),
  item text not null,
  status text not null default 'open'
    check (status in ('open', 'requested', 'partial', 'received', 'na')),
  requested_at date,
  received_at date,
  follow_up_at date,
  document_id uuid references deal_documents(id) on delete set null,
  notes text,
  sort_order integer not null default 0,
  template_key text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists deal_requests_deal_idx on deal_requests (deal_id, grp, sort_order);
create unique index if not exists deal_requests_template_key on deal_requests (deal_id, template_key)
  where template_key is not null;

-- ── Broker questions and things to confirm on site ───────────
create table if not exists deal_questions (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  kind text not null default 'broker' check (kind in ('broker', 'onsite', 'seller', 'lender', 'other')),
  question text not null,
  asked_of uuid references crm_contacts(id) on delete set null,
  asked_at date,
  answer text,
  answered_at date,
  impact text not null default 'medium' check (impact in ('low', 'medium', 'high')),
  status text not null default 'open' check (status in ('open', 'asked', 'answered', 'verified', 'dropped')),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists deal_questions_deal_idx on deal_questions (deal_id, status);

-- ── Deposits: earnest money, extension, go-hard ──────────────
create table if not exists deal_deposits (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  label text not null,
  amount numeric,
  due_date date,
  paid_at date,
  refundable_until date,            -- goes hard after this date
  holder text,                      -- title or escrow company
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists deal_deposits_deal_idx on deal_deposits (deal_id, due_date);

-- ── Pursuit costs: third-party reports, legal, travel ────────
create table if not exists deal_pursuit_costs (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  category text not null default 'third_party'
    check (category in ('third_party', 'legal', 'lender', 'travel', 'deposit_fee', 'other')),
  item text not null,
  vendor text,
  budget numeric,
  incurred numeric,
  ordered_at date,
  due_at date,
  received_at date,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists deal_pursuit_costs_deal_idx on deal_pursuit_costs (deal_id);

-- ── Triggers ─────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['deal_requests', 'deal_questions', 'deal_deposits', 'deal_pursuit_costs'] loop
    execute format('drop trigger if exists trg_%s_updated on public.%I', t, t);
    execute format('create trigger trg_%s_updated before update on public.%I
      for each row execute function acq_touch_updated_at()', t, t);
  end loop;
end $$;

-- A request marked received logs the date; reopening clears it.
create or replace function acq_request_before()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then new.created_by := coalesce(new.created_by, auth.uid()); end if;
  if new.status = 'received' and new.received_at is null then new.received_at := current_date; end if;
  if new.status in ('open', 'requested') then new.received_at := null; end if;
  if new.status = 'requested' and new.requested_at is null then new.requested_at := current_date; end if;
  return new;
end $$;
drop trigger if exists trg_deal_requests_before on deal_requests;
create trigger trg_deal_requests_before before insert or update on deal_requests
  for each row execute function acq_request_before();

-- The workflow starting is an event automations can hang off.
create or replace function acq_workflow_event()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.template_key = 'sop.start' then
    insert into acq_events (event_type, deal_id, actor_id, payload)
      values ('deal.workflow_started', new.deal_id, auth.uid(), '{}'::jsonb);
  end if;
  return null;
end $$;
drop trigger if exists trg_deal_checklist_workflow on deal_checklist_items;
create trigger trg_deal_checklist_workflow after insert on deal_checklist_items
  for each row execute function acq_workflow_event();
revoke execute on function acq_workflow_event() from public, anon, authenticated;

-- ── Row-level security ───────────────────────────────────────
do $$
declare t text; p record;
begin
  foreach t in array array['deal_requests', 'deal_questions', 'deal_deposits', 'deal_pursuit_costs'] loop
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

revoke all on public.deal_requests, public.deal_questions, public.deal_deposits, public.deal_pursuit_costs from anon;
