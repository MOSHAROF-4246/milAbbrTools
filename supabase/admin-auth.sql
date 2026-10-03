-- Mil Abbr Tools: authorised admin allow-list
-- Run in Supabase SQL Editor after creating your first Auth user.

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

drop policy if exists "Admins can read own authorization row" on public.admin_users;

create policy "Admins can read own authorization row"
on public.admin_users
for select
to authenticated
using (auth.uid() = user_id);

-- IMPORTANT:
-- Add only trusted accounts. Replace the email below with your real admin email.
--
-- insert into public.admin_users (user_id, role, active)
-- select id, 'owner', true
-- from auth.users
-- where email = 'YOUR_ADMIN_EMAIL@example.com'
-- on conflict (user_id) do update
-- set role = excluded.role,
--     active = excluded.active;

