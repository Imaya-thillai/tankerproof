-- create tankerproof schema and rls

create schema if not exists private;

-- 1. Core tables
create table public.society (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  created_at timestamptz not null default now()
);

create table public.member (
  society_id uuid not null references public.society(id) on delete cascade,
  user_id text not null references auth."user"(id) on delete cascade,
  role text not null check (role in ('guard', 'treasurer')),
  created_at timestamptz not null default now(),
  primary key (society_id, user_id)
);

create index member_user_id_idx on public.member (user_id);

create table public.tank (
  id uuid primary key default gen_random_uuid(),
  society_id uuid not null references public.society(id) on delete cascade,
  length_m numeric(5,2) not null check (length_m between 0.5 and 30),
  width_m numeric(5,2) not null check (width_m between 0.5 and 30),
  depth_cm integer check (depth_cm is null or depth_cm between 30 and 400),
  created_at timestamptz not null default now()
);

create index tank_society_id_idx on public.tank (society_id);

create table public.vendor (
  id uuid primary key default gen_random_uuid(),
  society_id uuid not null references public.society(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 60),
  phone text check (phone is null or char_length(trim(phone)) between 6 and 24),
  created_at timestamptz not null default now()
);

create index vendor_society_id_idx on public.vendor (society_id);
create unique index vendor_society_name_uidx on public.vendor (society_id, lower(name));

create table public.delivery (
  id uuid primary key default gen_random_uuid(),
  society_id uuid not null references public.society(id) on delete cascade,
  tank_id uuid not null references public.tank(id) on delete restrict,
  vendor_id uuid not null references public.vendor(id) on delete restrict,
  billed_l integer not null check (billed_l between 100 and 200000),
  pump_off boolean not null default true,
  before_cm numeric(6,1) not null default 0 check (before_cm between 0 and 400),
  after_cm numeric(6,1) not null default 0 check (after_cm between 0 and 400),
  before_photo text check (before_photo is null or char_length(before_photo) <= 200),
  after_photo text check (after_photo is null or char_length(after_photo) <= 200),
  before_at timestamptz,
  after_at timestamptz,
  captured_before_at timestamptz,
  captured_after_at timestamptz,
  ai_before_cm numeric(6,1) check (ai_before_cm is null or ai_before_cm between 0 and 400),
  ai_after_cm numeric(6,1) check (ai_after_cm is null or ai_after_cm between 0 and 400),
  received_l integer not null default 0 check (received_l >= 0),
  short_l integer not null default 0,
  short_pct numeric(6,1) not null default 0,
  status text not null default 'open' check (status in ('open', 'ok', 'short', 'needs_review', 'accepted', 'disputed')),
  token_hash text,
  token_expires_at timestamptz,
  token_used_at timestamptz,
  vendor_reply jsonb,
  billed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint delivery_after_exceeds_before check (after_at is null or after_cm > before_cm)
);

create index delivery_society_billed_idx on public.delivery (society_id, billed_at desc);
create index delivery_tank_id_idx on public.delivery (tank_id);
create index delivery_vendor_id_idx on public.delivery (vendor_id);
create unique index delivery_token_hash_uidx on public.delivery (token_hash) where token_hash is not null;

-- Server-only rate limiting table for vendor receipt token endpoints (no anon/authenticated grants)
create table public.token_rate_limit (
  bucket_key text primary key,
  window_start timestamptz not null default now(),
  hit_count integer not null default 1 check (hit_count >= 1)
);

-- 2. Non-recursive membership helpers in private schema (not served via /rest/rpc)
create or replace function private.my_society_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.society_id
  from public.member m
  where m.user_id = (select auth.uid());
$$;

create or replace function private.is_member(p_society_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.member m
    where m.society_id = p_society_id
      and m.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_treasurer(p_society_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.member m
    where m.society_id = p_society_id
      and m.user_id = (select auth.uid())
      and m.role = 'treasurer'
  );
$$;

revoke all on function private.my_society_ids() from public, anon;
revoke all on function private.is_member(uuid) from public, anon;
revoke all on function private.is_treasurer(uuid) from public, anon;

grant usage on schema private to authenticated;
grant execute on function private.my_society_ids() to authenticated;
grant execute on function private.is_member(uuid) to authenticated;
grant execute on function private.is_treasurer(uuid) to authenticated;

-- 3. Integrity and immutability triggers
create or replace function private.check_delivery_integrity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.tank t
    where t.id = new.tank_id and t.society_id = new.society_id
  ) then
    raise exception 'tank does not belong to society' using errcode = '23503';
  end if;

  if not exists (
    select 1 from public.vendor v
    where v.id = new.vendor_id and v.society_id = new.society_id
  ) then
    raise exception 'vendor does not belong to society' using errcode = '23503';
  end if;

  if tg_op = 'UPDATE' then
    -- Immutable core identity/bill once created
    if new.society_id <> old.society_id
      or new.tank_id <> old.tank_id
      or new.vendor_id <> old.vendor_id
      or new.billed_l <> old.billed_l then
      raise exception 'delivery identity and billed litres cannot be edited' using errcode = '55000';
    end if;

    -- Before reading is immutable once saved
    if old.before_at is not null then
      if new.before_cm is distinct from old.before_cm
        or new.before_photo is distinct from old.before_photo
        or new.before_at is distinct from old.before_at
        or new.captured_before_at is distinct from old.captured_before_at
        or new.ai_before_cm is distinct from old.ai_before_cm
        or new.pump_off is distinct from old.pump_off then
        raise exception 'before reading cannot be edited once saved' using errcode = '55000';
      end if;
    end if;

    -- After reading and server totals are immutable once saved
    if old.after_at is not null then
      if new.after_cm is distinct from old.after_cm
        or new.after_photo is distinct from old.after_photo
        or new.after_at is distinct from old.after_at
        or new.captured_after_at is distinct from old.captured_after_at
        or new.ai_after_cm is distinct from old.ai_after_cm
        or new.received_l is distinct from old.received_l
        or new.short_l is distinct from old.short_l
        or new.short_pct is distinct from old.short_pct then
        raise exception 'after reading cannot be edited once saved' using errcode = '55000';
      end if;
    end if;

    -- Vendor reply is single-use
    if old.vendor_reply is not null then
      if new.vendor_reply is distinct from old.vendor_reply
        or new.token_used_at is distinct from old.token_used_at
        or new.status is distinct from old.status then
        raise exception 'vendor reply cannot be edited once saved' using errcode = '55000';
      end if;
    end if;
  end if;

  return new;
end;
$$;

create trigger delivery_integrity_trg
  before insert or update on public.delivery
  for each row execute function private.check_delivery_integrity();

-- 4. Enable Row Level Security on every table
alter table public.society enable row level security;
alter table public.member enable row level security;
alter table public.tank enable row level security;
alter table public.vendor enable row level security;
alter table public.delivery enable row level security;
alter table public.token_rate_limit enable row level security;

-- 5. Policies: members see only their society; only treasurers manage tanks and vendors
-- society
create policy "society_select_member" on public.society
  for select to authenticated
  using (id in (select private.my_society_ids()));

create policy "society_update_treasurer" on public.society
  for update to authenticated
  using (private.is_treasurer(id))
  with check (private.is_treasurer(id));

-- member
create policy "member_select_same_society" on public.member
  for select to authenticated
  using (society_id in (select private.my_society_ids()));

create policy "member_insert_treasurer" on public.member
  for insert to authenticated
  with check (private.is_treasurer(society_id));

create policy "member_update_treasurer" on public.member
  for update to authenticated
  using (private.is_treasurer(society_id))
  with check (private.is_treasurer(society_id));

create policy "member_delete_treasurer" on public.member
  for delete to authenticated
  using (private.is_treasurer(society_id));

-- tank (members read, treasurers write)
create policy "tank_select_member" on public.tank
  for select to authenticated
  using (private.is_member(society_id));

create policy "tank_insert_treasurer" on public.tank
  for insert to authenticated
  with check (private.is_treasurer(society_id));

create policy "tank_update_treasurer" on public.tank
  for update to authenticated
  using (private.is_treasurer(society_id))
  with check (private.is_treasurer(society_id));

create policy "tank_delete_treasurer" on public.tank
  for delete to authenticated
  using (private.is_treasurer(society_id));

-- vendor (members read, treasurers write)
create policy "vendor_select_member" on public.vendor
  for select to authenticated
  using (private.is_member(society_id));

create policy "vendor_insert_treasurer" on public.vendor
  for insert to authenticated
  with check (private.is_treasurer(society_id));

create policy "vendor_update_treasurer" on public.vendor
  for update to authenticated
  using (private.is_treasurer(society_id))
  with check (private.is_treasurer(society_id));

create policy "vendor_delete_treasurer" on public.vendor
  for delete to authenticated
  using (private.is_treasurer(society_id));

-- delivery (members read safe columns only; mutations happen through server route handlers)
create policy "delivery_select_member" on public.delivery
  for select to authenticated
  using (private.is_member(society_id));

-- 6. Explicit grants (no anon access to any table; no token_hash exposure to authenticated)
grant select on public.society to authenticated;
grant update (name) on public.society to authenticated;

grant select, insert, update, delete on public.member to authenticated;

grant select, insert, update, delete on public.tank to authenticated;

grant select, insert, update, delete on public.vendor to authenticated;

grant select (
  id,
  society_id,
  tank_id,
  vendor_id,
  billed_l,
  pump_off,
  before_cm,
  after_cm,
  before_photo,
  after_photo,
  before_at,
  after_at,
  captured_before_at,
  captured_after_at,
  ai_before_cm,
  ai_after_cm,
  received_l,
  short_l,
  short_pct,
  status,
  vendor_reply,
  billed_at,
  created_at
) on public.delivery to authenticated;
