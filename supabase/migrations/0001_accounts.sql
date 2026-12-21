-- ============================================================================
-- WATATRADING · Cuentas de usuario y sincronización en la nube (fase 1)
-- Migración 0001: perfiles, unidades de sincronización y seguridad (RLS)
--
-- Cómo usarla:
--   Supabase → SQL Editor → pegar este archivo completo → Run.
--
-- Es idempotente: se puede ejecutar varias veces sin errores (create ... if
-- not exists, create or replace, drop ... if exists antes de triggers y
-- políticas). No necesita extensiones adicionales.
--
-- Modelo:
--   - public.profiles:   1 fila por cuenta de auth.users (username único).
--   - public.user_items: unidades granulares de sincronización por usuario
--                        (collection 'state' | 'settings'), con last-write-wins.
--   - El cliente (app Rust) usa la clave anon + la sesión del usuario; RLS
--     limita cada fila a auth.uid(). La clave service_role nunca va en la app.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. Perfiles de usuario
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  username     text not null,
  display_name text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Nombre de usuario único sin distinguir mayúsculas/minúsculas.
create unique index if not exists profiles_username_lower_key
  on public.profiles (lower(username));

alter table public.profiles enable row level security;

-- Cada usuario autenticado solo puede leer, crear y modificar su propio perfil.
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (auth.uid() = id);

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check (auth.uid() = id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);


-- ----------------------------------------------------------------------------
-- 2. Alta automática del perfil al registrarse
--    Trigger sobre auth.users: toma raw_user_meta_data->>'username' (o el
--    prefijo del correo si falta), normaliza a minúsculas [a-z0-9_.-], recorta
--    a 24 caracteres, garantiza mínimo 3 y, si el nombre ya existe, añade un
--    sufijo numérico (ana, ana2, ana3...).
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  max_len       constant integer := 24;
  raw_name      text;
  base_name     text;
  display_value text;
  candidate     text;
  suffix        integer := 1;
begin
  -- Nombre propuesto: metadato "username" o, si no viene, prefijo del correo.
  raw_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'username'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    ''
  );

  -- Normalización: minúsculas, solo [a-z0-9_.-] y máximo 24 caracteres.
  base_name := left(regexp_replace(lower(raw_name), '[^a-z0-9_.-]', '', 'g'), max_len);

  -- Mínimo 3 caracteres; si no, nombre genérico.
  if char_length(base_name) < 3 then
    base_name := 'usuario';
  end if;

  display_value := nullif(trim(new.raw_user_meta_data ->> 'display_name'), '');

  -- Primer intento con el nombre base; si choca con el índice único, sufijos
  -- 2, 3... El bucle con unique_violation también cubre altas simultáneas.
  -- on conflict (id) do nothing respeta un perfil ya creado para este id.
  candidate := base_name;
  suffix := 1;
  loop
    begin
      insert into public.profiles (id, username, display_name)
      values (new.id, candidate, coalesce(display_value, candidate))
      on conflict (id) do nothing;
      exit;
    exception when unique_violation then
      suffix := suffix + 1;
      candidate := left(base_name, greatest(1, max_len - char_length(suffix::text)))
                   || suffix::text;
    end;
  end loop;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- ----------------------------------------------------------------------------
-- 3. Unidades de sincronización (last-write-wins por unidad)
--    collection = 'state'    -> claves de nivel superior de AppStateData.
--    collection = 'settings' -> claves de AppStateData.settings.
--    updated_at lo envía el cliente (resuelve conflictos); server_updated_at
--    lo fija siempre el servidor mediante trigger.
-- ----------------------------------------------------------------------------
create table if not exists public.user_items (
  user_id           uuid not null references auth.users (id) on delete cascade,
  collection        text not null check (collection in ('state', 'settings')),
  item_id           text not null,
  data              jsonb,
  updated_at        timestamptz not null,
  server_updated_at timestamptz not null default now(),
  device_id         text,
  deleted           boolean not null default false,
  primary key (user_id, collection, item_id)
);

-- Índice explícito por usuario para lecturas de sync y borrado en la nube.
create index if not exists user_items_user_id_idx
  on public.user_items (user_id);

-- server_updated_at se recalcula en cada inserción o actualización.
create or replace function public.set_user_items_server_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.server_updated_at := now();
  return new;
end;
$$;

drop trigger if exists user_items_set_server_updated_at on public.user_items;
create trigger user_items_set_server_updated_at
  before insert or update on public.user_items
  for each row execute function public.set_user_items_server_updated_at();

alter table public.user_items enable row level security;

-- Cada usuario autenticado solo ve y modifica sus propias filas.
drop policy if exists user_items_select_own on public.user_items;
create policy user_items_select_own on public.user_items
  for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists user_items_insert_own on public.user_items;
create policy user_items_insert_own on public.user_items
  for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists user_items_update_own on public.user_items;
create policy user_items_update_own on public.user_items
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists user_items_delete_own on public.user_items;
create policy user_items_delete_own on public.user_items
  for delete to authenticated
  using (auth.uid() = user_id);


-- ----------------------------------------------------------------------------
-- 4. Grants explícitos
--    Solo el rol authenticated (con sesión) puede leer/escribir; RLS filtra
--    por auth.uid(). anon (sin sesión) no tiene permisos sobre estas tablas.
--    service_role se conserva para tareas de administración (nunca en la app).
-- ----------------------------------------------------------------------------
revoke all on public.profiles, public.user_items from anon;
revoke all on public.profiles, public.user_items from public;
revoke all on public.profiles, public.user_items from authenticated;

grant select, insert, update, delete on public.profiles, public.user_items to authenticated;
grant all on public.profiles, public.user_items to service_role;
