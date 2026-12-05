import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  import.meta.env.SUPABASE_URL,
  import.meta.env.SUPABASE_SERVICE_ROLE_KEY
);

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RE_DISP = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_IDS = 50;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}

function getIP(request) {
  return request.headers.get('x-nf-client-connection-ip')
    || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || request.headers.get('x-real-ip')
    || 'unknown';
}

// Límite simple en memoria (por instancia): suficiente para frenar abusos básicos
const ventanas = new Map();
function limitado(clave, max, ms = 60000) {
  const ahora = Date.now();
  const lista = (ventanas.get(clave) || []).filter(t => ahora - t < ms);
  if (lista.length >= max) {
    ventanas.set(clave, lista);
    return true;
  }
  lista.push(ahora);
  ventanas.set(clave, lista);
  if (ventanas.size > 5000) {
    for (const [k, v] of ventanas) if (!v.length || ahora - v[v.length - 1] > ms) ventanas.delete(k);
  }
  return false;
}

// La tabla o la función todavía no existen (el SQL aún no se ejecutó)
function noDisponible(error) {
  if (!error) return false;
  const c = error.code || '';
  const m = (error.message || '').toLowerCase();
  return c === 'PGRST205' || c === 'PGRST202' || c === '42P01' || c === '42883'
    || m.includes('schema cache') || m.includes('reels_me_gusta');
}

function dispositivo(request) {
  const d = request.headers.get('x-dispositivo-id') || '';
  return RE_DISP.test(d) ? d : null;
}

async function contar(reelId) {
  const { count, error } = await supabase
    .from('reels_me_gusta')
    .select('id', { count: 'exact', head: true })
    .eq('reel_id', reelId);
  if (error) throw error;
  return count || 0;
}

// GET /api/reels-me-gusta?ids=a,b,c  (cabecera x-dispositivo-id)
export async function GET({ request }) {
  try {
    const ip = getIP(request);
    if (limitado('g:' + ip, 120)) return json({ error: 'Demasiadas solicitudes' }, 429);

    const url = new URL(request.url);
    const ids = [...new Set((url.searchParams.get('ids') || '').split(',').map(s => s.trim()).filter(Boolean))];
    if (!ids.length || ids.length > MAX_IDS || !ids.every(i => RE_UUID.test(i))) {
      return json({ error: 'ids inválidos' }, 400);
    }
    const disp = dispositivo(request);

    const { data: conteos, error: e1 } = await supabase.rpc('reels_me_gusta_conteos', { ids });
    if (e1) {
      if (noDisponible(e1)) return json({ disponible: false });
      return json({ error: 'No se pudo leer' }, 500);
    }

    const reels = {};
    ids.forEach(i => { reels[i] = { count: 0, liked: false }; });
    (conteos || []).forEach(c => { if (reels[c.reel_id]) reels[c.reel_id].count = Number(c.total) || 0; });

    if (disp) {
      const { data: propios, error: e2 } = await supabase
        .from('reels_me_gusta')
        .select('reel_id')
        .eq('dispositivo_id', disp)
        .in('reel_id', ids);
      if (e2) {
        if (noDisponible(e2)) return json({ disponible: false });
        return json({ error: 'No se pudo leer' }, 500);
      }
      (propios || []).forEach(p => { if (reels[p.reel_id]) reels[p.reel_id].liked = true; });
    }

    return json({ disponible: true, reels });
  } catch (e) {
    return json({ error: 'Error del servidor' }, 500);
  }
}

// POST { reel_id, me_gusta: true|false }  (cabecera x-dispositivo-id)
export async function POST({ request }) {
  try {
    const ip = getIP(request);
    const disp = dispositivo(request);
    if (!disp) return json({ error: 'Dispositivo inválido' }, 400);
    if (limitado('p:' + ip, 60) || limitado('d:' + disp, 20)) {
      return json({ error: 'Demasiadas solicitudes, espera un momento' }, 429);
    }

    let body = null;
    try { body = await request.json(); } catch (e) {}
    const reelId = body && typeof body.reel_id === 'string' ? body.reel_id.trim() : '';
    if (!RE_UUID.test(reelId)) return json({ error: 'reel_id inválido' }, 400);
    if (typeof body.me_gusta !== 'boolean') return json({ error: 'me_gusta debe ser true o false' }, 400);

    if (body.me_gusta) {
      const { error } = await supabase
        .from('reels_me_gusta')
        .upsert({ reel_id: reelId, dispositivo_id: disp }, { onConflict: 'reel_id,dispositivo_id', ignoreDuplicates: true });
      if (error) {
        if (noDisponible(error)) return json({ disponible: false });
        if (error.code === '23503') return json({ error: 'Reel no encontrado' }, 404);
        return json({ error: 'No se pudo guardar' }, 500);
      }
    } else {
      const { error } = await supabase
        .from('reels_me_gusta')
        .delete()
        .eq('reel_id', reelId)
        .eq('dispositivo_id', disp);
      if (error) {
        if (noDisponible(error)) return json({ disponible: false });
        return json({ error: 'No se pudo guardar' }, 500);
      }
    }

    let count;
    try {
      count = await contar(reelId);
    } catch (e) {
      if (noDisponible(e)) return json({ disponible: false });
      return json({ error: 'No se pudo contar' }, 500);
    }
    return json({ disponible: true, liked: body.me_gusta, count });
  } catch (e) {
    return json({ error: 'Error del servidor' }, 500);
  }
}
