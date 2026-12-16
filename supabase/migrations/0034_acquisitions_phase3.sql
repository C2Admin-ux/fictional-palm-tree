-- 0034: Acquisitions, phase 3 — the deal room.
--
-- What a middle-market CIO needs next once the pipeline and life cycle
-- exist (0031, 0033):
--   * Deal documents (deal_documents): OM, rent roll, T12, LOI, PSA,
--     third-party reports and the rest, each a file in the private
--     c2-documents bucket or a link, with a "requested" state so the
--     DD request list lives on the deal.
--   * Comps (deal_comps): sale and rent comps per deal, so pricing and
--     rent assumptions can be defended at IC.
--   * Investment case on the deal (thesis, business plan, risks, hold),
--     which feeds the printable IC memo.
--   * Equity raise detail on deal_contacts: the investing entity, a
--     follow-up date and the date funds arrived.
--
-- Safe to run more than once. Nothing here touches Asset Management.

-- ── Deals: investment case ───────────────────────────────────
alter table deals add column if not exists thesis text;
alter table deals add column if not exists business_plan text;
alter table deals add column if not exists risks text;
alter table deals add column if not exists hold_years int;

-- ── Deal contacts: equity raise detail ───────────────────────
alter table deal_contacts add column if not exists entity_name text;
alter table deal_contacts add column if not exists follow_up_date date;
alter table deal_contacts add column if not exists funded_on date;
create index if not exists deal_contacts_follow_up_idx on deal_contacts (follow_up_date)
  where follow_up_date is not null;

-- ── Documents ────────────────────────────────────────────────
create table if not exists deal_documents (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  doc_type text not null default 'other' check (doc_type in (
    'om', 'rent_roll', 't12', 'financials', 'loi', 'psa', 'amendment', 'appraisal', 'pca',
    'environmental', 'title', 'survey', 'insurance', 'loan', 'operating_agreement', 'ic_memo',
    'photos', 'other')),
  title text not null,
  file_path text,
  url text,
  as_of date,
  status text not null default 'received' check (status in ('requested', 'received', 'reviewed')),
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint deal_documents_has_source check (file_path is not null or url is not null or status = 'requested')
);
create index if not exists deal_documents_deal_idx on deal_documents (deal_id, doc_type);

-- ── Comps ────────────────────────────────────────────────────
create table if not exists deal_comps (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  kind text not null check (kind in ('sale', 'rent')),
  name text not null,
  address text,
  distance_mi numeric,
  units int,
  year_built int,
  sale_date date,
  sale_price numeric,
  cap_rate numeric,
  avg_rent numeric,
  avg_sf numeric,
  occupancy numeric,
  source text,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists deal_comps_deal_idx on deal_comps (deal_id, kind);

-- ── Triggers ─────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['deal_documents', 'deal_comps'] loop
    execute format('drop trigger if exists trg_%s_updated on public.%I', t, t);
    execute format('create trigger trg_%s_updated before update on public.%I
      for each row execute function acq_touch_updated_at()', t, t);
  end loop;
end $$;

-- A document arriving is the hook for "OM received, start the quick
-- underwrite" and "rent roll in, refresh the model" automations.
create or replace function acq_document_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into acq_events (event_type, deal_id, actor_id, payload)
      values (case when new.status = 'requested' then 'document.requested' else 'document.received' end,
              new.deal_id, auth.uid(),
              jsonb_build_object('document_id', new.id, 'doc_type', new.doc_type, 'title', new.title,
                                 'status', new.status));
  end if;
  return null;
end $$;

drop trigger if exists trg_deal_documents_after on deal_documents;
create trigger trg_deal_documents_after after insert or update of status on deal_documents
  for each row execute function acq_document_after();

-- ── Row-level security ───────────────────────────────────────
do $$
declare t text; p record;
begin
  foreach t in array array['deal_documents', 'deal_comps'] loop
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

revoke all on public.deal_documents, public.deal_comps from anon;
