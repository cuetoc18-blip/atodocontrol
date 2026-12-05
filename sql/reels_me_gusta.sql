-- Me gusta de los reels (A Todo Control)
-- Es idempotente: se puede ejecutar varias veces sin dañar nada.
-- Ejecutar en Supabase (SQL Editor). No toca reels ni otras tablas.

-- 1) Tabla: un me gusta por dispositivo (id anónimo guardado en el navegador) y reel
create table if not exists public.reels_me_gusta (
  id             uuid primary key default gen_random_uuid(),
  reel_id        uuid not null references public.reels(id) on delete cascade,
  dispositivo_id text not null check (char_length(dispositivo_id) between 8 and 64),
  creado_en      timestamptz not null default now(),
  constraint reels_me_gusta_unico unique (reel_id, dispositivo_id)
);

create index if not exists reels_me_gusta_reel_idx on public.reels_me_gusta (reel_id);

-- 2) Seguridad: RLS activada y SIN políticas públicas.
--    Solo el servidor (service role) puede leer o escribir; el navegador nunca toca la tabla.
alter table public.reels_me_gusta enable row level security;

-- 3) Función para contar me gusta de varios reels de una sola vez (solo servidor)
create or replace function public.reels_me_gusta_conteos(ids uuid[])
returns table (reel_id uuid, total bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select m.reel_id, count(*)::bigint as total
  from public.reels_me_gusta m
  where m.reel_id = any(ids)
  group by m.reel_id;
$$;

revoke all on function public.reels_me_gusta_conteos(uuid[]) from public, anon, authenticated;
grant execute on function public.reels_me_gusta_conteos(uuid[]) to service_role;

-- 4) Conserva los me gusta que ya existían en la tabla vieja reel_likes (por IP).
--    Se copian como dispositivos "ip:<ip>" y solo si el reel todavía existe.
do $$
begin
  if to_regclass('public.reel_likes') is not null then
    insert into public.reels_me_gusta (reel_id, dispositivo_id, creado_en)
    select l.reel_id, left('ip:' || l.ip, 64), coalesce(l.created_at, now())
    from public.reel_likes l
    join public.reels r on r.id = l.reel_id
    where l.ip is not null and char_length('ip:' || l.ip) >= 8
    on conflict (reel_id, dispositivo_id) do nothing;
  end if;
end $$;
