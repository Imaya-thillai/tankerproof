-- TankerProof idempotent seed data.
-- Create demo users FIRST via:
--   aws amplifygen3 local backend user create --email treasurer@tankerproof.demo --name "Meera Kulkarni"
--   aws amplifygen3 local backend user create --email guard@tankerproof.demo --name "Ramesh Patil"
--   aws amplifygen3 local backend user create --email judge@tankerproof.demo --name "Hackathon Judge"
-- (or run scripts/seed-users.mjs).

-- Primary demo society: Sai Nivas CHS
insert into public.society (id, name)
values ('00000000-0000-4000-8000-000000000001', 'Sai Nivas CHS')
on conflict (id) do nothing;

-- Memberships (only inserted if the auth user exists)
insert into public.member (society_id, user_id, role)
select '00000000-0000-4000-8000-000000000001', id, 'treasurer'
from auth."user"
where email = 'treasurer@tankerproof.demo'
on conflict (society_id, user_id) do nothing;

insert into public.member (society_id, user_id, role)
select '00000000-0000-4000-8000-000000000001', id, 'guard'
from auth."user"
where email = 'guard@tankerproof.demo'
on conflict (society_id, user_id) do nothing;

-- Limited-rights judge login (guard role: can record/inspect, cannot change setup/tanks/vendors or list full register)
insert into public.member (society_id, user_id, role)
select '00000000-0000-4000-8000-000000000001', id, 'guard'
from auth."user"
where email = 'judge@tankerproof.demo'
on conflict (society_id, user_id) do nothing;

-- Sump tank (4 m x 3 m x 210 cm -> 120 L per cm)
insert into public.tank (id, society_id, length_m, width_m, depth_cm)
values ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001', 4.00, 3.00, 210)
on conflict (id) do nothing;

-- Vendors
insert into public.vendor (id, society_id, name, phone)
values
  ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000001', 'Shree Jal Tankers', '+91 98200 41127'),
  ('00000000-0000-4000-8000-000000000202', '00000000-0000-4000-8000-000000000001', 'Ganga Aqua Supply', '+91 98670 22840'),
  ('00000000-0000-4000-8000-000000000203', '00000000-0000-4000-8000-000000000001', 'Sahyadri Water Movers', null)
on conflict (id) do nothing;

-- Sample deliveries (4 x 3 m tank -> 120 L/cm)
insert into public.delivery (
  id, society_id, tank_id, vendor_id, billed_l, pump_off,
  before_cm, after_cm, before_photo, after_photo,
  before_at, after_at, captured_before_at, captured_after_at,
  ai_before_cm, ai_after_cm,
  received_l, short_l, short_pct, status, vendor_reply, billed_at
)
values
  -- Short delivery (15.0% short: 12000 billed, 10200 received)
  (
    '00000000-0000-4000-8000-000000000301',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000201',
    12000, true,
    42.0, 127.0, 'seed:before', 'seed:after',
    date_trunc('month', now()) + interval '1 day 8 hours',
    date_trunc('month', now()) + interval '1 day 8 hours 32 minutes',
    date_trunc('month', now()) + interval '1 day 8 hours',
    date_trunc('month', now()) + interval '1 day 8 hours 32 minutes',
    42.5, 126.5,
    10200, 1800, 15.0, 'short', null,
    date_trunc('month', now()) + interval '1 day 8 hours'
  ),
  -- OK delivery (1.0% short: 10000 billed, 9900 received)
  (
    '00000000-0000-4000-8000-000000000302',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000201',
    10000, true,
    30.0, 112.5, 'seed:before', 'seed:after',
    date_trunc('month', now()) + interval '3 days 9 hours',
    date_trunc('month', now()) + interval '3 days 9 hours 28 minutes',
    date_trunc('month', now()) + interval '3 days 9 hours',
    date_trunc('month', now()) + interval '3 days 9 hours 28 minutes',
    30.0, 112.0,
    9900, 100, 1.0, 'ok', null,
    date_trunc('month', now()) + interval '3 days 9 hours'
  ),
  -- Disputed short delivery (7.0% short: 8000 billed, 7440 received)
  (
    '00000000-0000-4000-8000-000000000303',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000202',
    8000, true,
    25.0, 87.0, 'seed:before', 'seed:after',
    date_trunc('month', now()) + interval '5 days 10 hours',
    date_trunc('month', now()) + interval '5 days 10 hours 35 minutes',
    date_trunc('month', now()) + interval '5 days 10 hours',
    date_trunc('month', now()) + interval '5 days 10 hours 35 minutes',
    25.5, 86.5,
    7440, 560, 7.0, 'disputed',
    jsonb_build_object(
      'action', 'dispute',
      'note', 'Our slip shows 7,440 L delivered. The gauge was read before the water settled.',
      'at', (date_trunc('month', now()) + interval '5 days 13 hours')::text
    ),
    date_trunc('month', now()) + interval '5 days 10 hours'
  ),
  -- Accepted short delivery (11.1% short: 9000 billed, 8004 received)
  (
    '00000000-0000-4000-8000-000000000304',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000203',
    9000, true,
    20.0, 86.7, 'seed:before', 'seed:after',
    date_trunc('month', now()) + interval '7 days 11 hours',
    date_trunc('month', now()) + interval '7 days 11 hours 30 minutes',
    date_trunc('month', now()) + interval '7 days 11 hours',
    date_trunc('month', now()) + interval '7 days 11 hours 30 minutes',
    20.0, 87.0,
    8004, 996, 11.1, 'accepted',
    jsonb_build_object(
      'action', 'accept',
      'note', 'Accepted. Short delivery agreed — credit note raised.',
      'at', (date_trunc('month', now()) + interval '7 days 14 hours')::text
    ),
    date_trunc('month', now()) + interval '7 days 11 hours'
  ),
  -- Needs review (AI reading differed by > 2 cm / pump not off)
  (
    '00000000-0000-4000-8000-000000000305',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000201',
    8000, false,
    22.0, 86.7, 'seed:before', 'seed:after',
    date_trunc('month', now()) + interval '9 days 8 hours',
    date_trunc('month', now()) + interval '9 days 8 hours 25 minutes',
    date_trunc('month', now()) + interval '9 days 8 hours',
    date_trunc('month', now()) + interval '9 days 8 hours 25 minutes',
    22.0, 90.0,
    7764, 236, 3.0, 'needs_review', null,
    date_trunc('month', now()) + interval '9 days 8 hours'
  ),
  -- Previous month delivery
  (
    '00000000-0000-4000-8000-000000000306',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000202',
    10000, true,
    31.0, 101.0, 'seed:before', 'seed:after',
    date_trunc('month', now()) - interval '15 days',
    date_trunc('month', now()) - interval '15 days' + interval '30 minutes',
    date_trunc('month', now()) - interval '15 days',
    date_trunc('month', now()) - interval '15 days' + interval '30 minutes',
    31.0, 101.5,
    8400, 1600, 16.0, 'short', null,
    date_trunc('month', now()) - interval '15 days'
  ),
  -- Open delivery waiting for after reading
  (
    '00000000-0000-4000-8000-000000000307',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000202',
    10000, true,
    29.0, 0, 'seed:before', null,
    now() - interval '18 minutes', null,
    now() - interval '18 minutes', null,
    null, null,
    0, 0, 0, 'open', null,
    now() - interval '25 minutes'
  )
on conflict (id) do nothing;
