-- WATATRADING · Vinculación de dispositivos por QR (inicio de sesión sin contraseña).
-- La tabla solo la usa la Edge Function `device-link` (clave service_role); los
-- clientes no tienen acceso directo: RLS activo sin políticas y permisos revocados.
-- Idempotente: se puede pegar varias veces en el SQL Editor.

create table if not exists public.device_links (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  status text not null default 'pending' check (status in ('pending', 'approved', 'claimed')),
  user_id uuid references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  approved_at timestamptz,
  claimed_at timestamptz
);

create index if not exists device_links_expires_at_idx on public.device_links (expires_at);

alter table public.device_links enable row level security;

revoke all on table public.device_links from public, anon, authenticated;
grant all on table public.device_links to service_role;
