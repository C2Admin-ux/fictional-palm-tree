-- Property access codes (Nick, 2026-12-16): door, gate, lockbox and
-- similar codes kept on each property's page, visible to partners only.
--
-- Design:
--   * The code itself lives in Supabase Vault (encrypted at rest). The
--     table only holds the vault secret's id, so table dumps, exports and
--     backups never contain a code.
--   * Partners only, enforced here: RLS on both tables, column grants that
--     hide secret_id, and a partner check inside every function. Nobody
--     can write the tables directly; add / edit / reveal / delete go
--     through the four functions below.
--   * Every reveal, add, change and delete is written to
--     property_code_access_log (who, what, when; never the code).
--
-- NOTE: partner-only is only as strong as the role column. Until the
-- role-change guard (review migration 0029) is applied, any signed-in user
-- can set their own role to partner. If the review's 0030 is applied later,
-- exclude these two tables from its policy loop so it doesn't widen reads.

create table if not exists public.property_codes (
  id              uuid primary key default gen_random_uuid(),
  property_id     uuid not null references public.properties(id) on delete cascade,
  code_type       text not null check (code_type = any (array[
                    'gate', 'building_entry', 'unit_door', 'lockbox', 'padlock',
                    'mailroom', 'laundry', 'alarm', 'wifi', 'other'])),
  location        text not null check (length(btrim(location)) between 1 and 200),
  notes           text check (notes is null or length(notes) <= 2000),
  secret_id       uuid not null,
  code_changed_on date,
  created_at      timestamptz not null default now(),
  created_by      uuid,
  updated_at      timestamptz not null default now(),
  updated_by      uuid
);
create index if not exists property_codes_property_idx on public.property_codes (property_id);

create table if not exists public.property_code_access_log (
  id           bigint generated always as identity primary key,
  code_id      uuid not null,          -- no FK: the log outlives a deleted code
  property_id  uuid not null references public.properties(id) on delete cascade,
  code_label   text not null,          -- type + location snapshot, never the code
  action       text not null check (action = any (array['reveal', 'add', 'change_code', 'edit', 'delete'])),
  actor        uuid,
  at           timestamptz not null default now()
);
create index if not exists property_code_access_log_property_idx
  on public.property_code_access_log (property_id, at desc);

alter table public.property_codes enable row level security;
alter table public.property_code_access_log enable row level security;

-- Supabase grants everything on new public tables to anon/authenticated by
-- default. Take it all back, then give partners read on the safe columns.
revoke all on public.property_codes from public, anon, authenticated;
revoke all on public.property_code_access_log from public, anon, authenticated;
grant select (id, property_id, code_type, location, notes, code_changed_on,
              created_at, created_by, updated_at, updated_by)
  on public.property_codes to authenticated;
grant select on public.property_code_access_log to authenticated;

drop policy if exists "property_codes: partners read" on public.property_codes;
create policy "property_codes: partners read" on public.property_codes
  for select to authenticated
  using ((select public.current_user_role()) = 'partner');

drop policy if exists "property_code_log: partners read" on public.property_code_access_log;
create policy "property_code_log: partners read" on public.property_code_access_log
  for select to authenticated
  using ((select public.current_user_role()) = 'partner');

-- ── Helpers ──────────────────────────────────────────────────

create or replace function public._property_code_require_partner()
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null
     or coalesce((select p.role from public.user_profiles p where p.id = auth.uid()), '') <> 'partner' then
    raise exception 'Only partners can use property codes' using errcode = '42501';
  end if;
end $$;

create or replace function public._property_code_label(p_type text, p_location text)
returns text
language sql immutable set search_path = ''
as $$ select initcap(replace(p_type, '_', ' ')) || ' · ' || p_location $$;

-- ── Add ─────────────────────────────────────────────────────

create or replace function public.add_property_code(
  p_property_id uuid,
  p_code_type text,
  p_location text,
  p_code text,
  p_notes text default null,
  p_code_changed_on date default null
) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
  v_secret uuid;
begin
  perform public._property_code_require_partner();
  if p_code is null or length(btrim(p_code)) = 0 or length(p_code) > 200 then
    raise exception 'Enter a code (200 characters at most)' using errcode = '22023';
  end if;
  if not exists (select 1 from public.properties where id = p_property_id) then
    raise exception 'Property not found' using errcode = 'P0002';
  end if;

  v_secret := vault.create_secret(btrim(p_code), 'property_code:' || v_id::text, 'C2Admin property access code');

  insert into public.property_codes
    (id, property_id, code_type, location, notes, secret_id, code_changed_on, created_by, updated_by)
  values
    (v_id, p_property_id, p_code_type, btrim(p_location), nullif(btrim(p_notes), ''), v_secret,
     coalesce(p_code_changed_on, current_date), auth.uid(), auth.uid());

  insert into public.property_code_access_log (code_id, property_id, code_label, action, actor)
  values (v_id, p_property_id, public._property_code_label(p_code_type, btrim(p_location)), 'add', auth.uid());

  return v_id;
end $$;

-- ── Edit details and/or change the code ─────────────────────
-- p_new_code null or blank = keep the current code.

create or replace function public.update_property_code(
  p_id uuid,
  p_code_type text,
  p_location text,
  p_notes text,
  p_code_changed_on date,
  p_new_code text default null
) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_row public.property_codes;
  v_changing boolean := p_new_code is not null and length(btrim(p_new_code)) > 0;
begin
  perform public._property_code_require_partner();
  select * into v_row from public.property_codes where id = p_id for update;
  if v_row.id is null then
    raise exception 'Code not found' using errcode = 'P0002';
  end if;
  if v_changing and length(p_new_code) > 200 then
    raise exception 'Codes are 200 characters at most' using errcode = '22023';
  end if;

  if v_changing then
    perform vault.update_secret(v_row.secret_id, btrim(p_new_code));
  end if;

  update public.property_codes
     set code_type = p_code_type,
         location = btrim(p_location),
         notes = nullif(btrim(p_notes), ''),
         code_changed_on = case
           when v_changing and (p_code_changed_on is null or p_code_changed_on = v_row.code_changed_on)
             then current_date
           else p_code_changed_on end,
         updated_at = now(),
         updated_by = auth.uid()
   where id = p_id;

  insert into public.property_code_access_log (code_id, property_id, code_label, action, actor)
  values (p_id, v_row.property_id, public._property_code_label(p_code_type, btrim(p_location)),
          case when v_changing then 'change_code' else 'edit' end, auth.uid());
end $$;

-- ── Reveal (the only way a code leaves the database) ────────

create or replace function public.reveal_property_code(p_id uuid)
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_row public.property_codes;
  v_code text;
begin
  perform public._property_code_require_partner();
  select * into v_row from public.property_codes where id = p_id;
  if v_row.id is null then
    raise exception 'Code not found' using errcode = 'P0002';
  end if;

  select s.decrypted_secret into v_code from vault.decrypted_secrets s where s.id = v_row.secret_id;

  insert into public.property_code_access_log (code_id, property_id, code_label, action, actor)
  values (p_id, v_row.property_id, public._property_code_label(v_row.code_type, v_row.location), 'reveal', auth.uid());

  return v_code;
end $$;

-- ── Delete ──────────────────────────────────────────────────

create or replace function public.delete_property_code(p_id uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_row public.property_codes;
begin
  perform public._property_code_require_partner();
  select * into v_row from public.property_codes where id = p_id;
  if v_row.id is null then
    raise exception 'Code not found' using errcode = 'P0002';
  end if;

  delete from public.property_codes where id = p_id;  -- trigger removes the vault secret

  insert into public.property_code_access_log (code_id, property_id, code_label, action, actor)
  values (p_id, v_row.property_id, public._property_code_label(v_row.code_type, v_row.location), 'delete', auth.uid());
end $$;

-- A deleted code row (by the function above or by a property cascade)
-- takes its encrypted secret with it.
create or replace function public._property_code_drop_secret()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return old;
end $$;

drop trigger if exists trg_property_code_drop_secret on public.property_codes;
create trigger trg_property_code_drop_secret
  after delete on public.property_codes
  for each row execute function public._property_code_drop_secret();

-- ── Function access ─────────────────────────────────────────
-- Helpers and the trigger: nobody calls them over the API.
revoke execute on function public._property_code_require_partner() from public, anon, authenticated;
revoke execute on function public._property_code_label(text, text) from public, anon, authenticated;
revoke execute on function public._property_code_drop_secret() from public, anon, authenticated;
-- The four actions: signed-in users only (each checks partner itself).
revoke execute on function public.add_property_code(uuid, text, text, text, text, date) from public, anon;
revoke execute on function public.update_property_code(uuid, text, text, text, date, text) from public, anon;
revoke execute on function public.reveal_property_code(uuid) from public, anon;
revoke execute on function public.delete_property_code(uuid) from public, anon;
grant execute on function public.add_property_code(uuid, text, text, text, text, date) to authenticated;
grant execute on function public.update_property_code(uuid, text, text, text, date, text) to authenticated;
grant execute on function public.reveal_property_code(uuid) to authenticated;
grant execute on function public.delete_property_code(uuid) to authenticated;
