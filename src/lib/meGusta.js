// Cliente de "me gusta" para reels (solo navegador).
// - Id de dispositivo anónimo en localStorage.
// - Agrupa varias consultas en una sola petición.
// - Si la base de datos aún no está lista, los me gusta funcionan solo en este dispositivo.

const KEY_DISP = 'atc_dispositivo';
const KEY_LOCAL = 'atc_me_gusta';
const RE_DISP = /^[A-Za-z0-9_-]{16,64}$/;
const ENDPOINT = '/api/reels-me-gusta';

let dispMemoria = null;

function aleatorio() {
  try {
    if (crypto.randomUUID) return crypto.randomUUID();
  } catch (e) {}
  let s = '';
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

export function dispositivoId() {
  try {
    let d = localStorage.getItem(KEY_DISP);
    if (!d || !RE_DISP.test(d)) {
      d = aleatorio();
      localStorage.setItem(KEY_DISP, d);
    }
    return d;
  } catch (e) {
    if (!dispMemoria) dispMemoria = aleatorio();
    return dispMemoria;
  }
}

function leerLocal() {
  try {
    const o = JSON.parse(localStorage.getItem(KEY_LOCAL) || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch (e) {
    return {};
  }
}

function guardarLocal(reelId, estado) {
  try {
    const o = leerLocal();
    o[reelId] = estado;
    localStorage.setItem(KEY_LOCAL, JSON.stringify(o));
  } catch (e) {}
}

export function estadoLocal(reelId) {
  const e = leerLocal()[reelId];
  return e && typeof e === 'object' ? { liked: !!e.liked, count: Math.max(0, Number(e.count) || 0) } : null;
}

// Agrupa los pedidos de varios botones en una sola petición
let cola = new Map(); // reelId -> [resolve]
let temporizador = null;

function vaciarCola() {
  temporizador = null;
  const actual = cola;
  cola = new Map();
  const ids = [...actual.keys()];
  for (let i = 0; i < ids.length; i += 50) {
    const lote = ids.slice(i, i + 50);
    pedirLote(lote).then(res => {
      lote.forEach(id => actual.get(id).forEach(r => r(res(id))));
    });
  }
}

async function pedirLote(ids) {
  try {
    const r = await fetch(ENDPOINT + '?ids=' + encodeURIComponent(ids.join(',')), {
      headers: { 'x-dispositivo-id': dispositivoId() },
      cache: 'no-store'
    });
    const data = await r.json().catch(() => null);
    if (r.ok && data && data.disponible && data.reels) {
      return id => {
        const e = data.reels[id] || { count: 0, liked: false };
        const est = { disponible: true, count: e.count || 0, liked: !!e.liked };
        guardarLocal(id, { liked: est.liked, count: est.count });
        return est;
      };
    }
  } catch (e) {}
  return id => {
    const l = estadoLocal(id);
    return { disponible: false, count: l ? l.count : 0, liked: l ? l.liked : false };
  };
}

// Devuelve { disponible, count, liked } para un reel
export function obtenerEstado(reelId) {
  return new Promise(resolve => {
    if (!cola.has(reelId)) cola.set(reelId, []);
    cola.get(reelId).push(resolve);
    if (!temporizador) temporizador = setTimeout(vaciarCola, 30);
  });
}

// Pone o quita el me gusta. Lanza error solo si el servidor rechaza la acción
// (en ese caso quien llama debe deshacer el cambio optimista).
export async function fijarMeGusta(reelId, meGusta) {
  const r = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-dispositivo-id': dispositivoId() },
    body: JSON.stringify({ reel_id: reelId, me_gusta: !!meGusta })
  });
  const data = await r.json().catch(() => null);
  if (r.ok && data && data.disponible === false) {
    // La tabla aún no existe: se queda guardado solo en este dispositivo
    return { disponible: false };
  }
  if (!r.ok || !data || data.error) {
    throw new Error((data && data.error) || 'Error ' + r.status);
  }
  guardarLocal(reelId, { liked: !!data.liked, count: data.count || 0 });
  return { disponible: true, liked: !!data.liked, count: data.count || 0 };
}

export function guardarSoloLocal(reelId, liked, count) {
  guardarLocal(reelId, { liked: !!liked, count: Math.max(0, count) });
}
