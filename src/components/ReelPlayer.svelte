<script>
  import { onMount, onDestroy } from 'svelte';
  import BotonMeGusta from './BotonMeGusta.svelte';
  import DescripcionVerMas from './DescripcionVerMas.svelte';

  export let id;
  export let videoUrl = '';
  export let titulo = '';
  export let descripcion = '';
  export let imagenUrl = '';

  let videoEl;
  let playBtnEl;
  let posterEl;
  let capa;
  let reels = [];
  let idx = 0;
  const preloadedImages = {};
  let touchStartY = 0;
  let touchEndY = 0;
  let sonidoActivado = false;
  let descExpandida = false;
  // Reel que se está viendo (cambia al deslizar; `id` solo es el inicial)
  $: reelIdActual = (reels[idx] && reels[idx].id) || id;

  // Reserva de videos: el actual + como máximo el siguiente y el anterior
  const pool = new Map(); // reelId -> { el, hls, url, nivel }
  const BUFFER_PRECARGA = 6;   // segundos del vecino, luego se detiene la descarga
  const BUFFER_REPRODUCIR = 15;
  let gen = 0;                 // evita que un cambio viejo pise al actual
  let precargaTimer = null;

  function isHls(url) {
    return url && url.includes('.m3u8');
  }

  function fuente(r) {
    return (r && (r.hls_url || r.video_url)) || '';
  }

  function preloadImage(url) {
    if (!url || preloadedImages[url]) return;
    const img = new Image();
    img.src = url;
    preloadedImages[url] = img;
  }

  function soloPortadas() {
    try {
      const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (!c) return false;
      return !!c.saveData || /(^|-)2g$/.test(c.effectiveType || '');
    } catch (e) {
      return false;
    }
  }

  async function loadHlsJs() {
    if (window.Hls) return;
    if (!window.__hlsJsPromise) {
      window.__hlsJsPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.15/dist/hls.min.js';
        s.onload = resolve;
        s.onerror = reject;
        document.head.appendChild(s);
      });
    }
    await window.__hlsJsPromise;
  }

  function crearVideo(poster) {
    const v = document.createElement('video');
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.loop = true;
    v.muted = true;
    v.preload = 'auto';
    if (poster) v.poster = poster;
    v.className = 'reel-vid';
    if (capa) capa.appendChild(v);
    return v;
  }

  function liberar(reelId) {
    const s = pool.get(reelId);
    if (!s) return;
    try { if (s.hls) s.hls.destroy(); } catch (e) {}
    try {
      s.el.pause();
      s.el.removeAttribute('src');
      s.el.load();
      s.el.remove();
    } catch (e) {}
    pool.delete(reelId);
  }

  function liberarTodos() {
    for (const id of [...pool.keys()]) liberar(id);
  }

  function limitarPrecarga(s) {
    if (!s || !s.hls || !window.Hls || s.limiteOn) return;
    s.limiteOn = true;
    const check = () => {
      if (!s.hls || s.nivel === 2) return;
      try {
        const b = s.el.buffered;
        let dur = 0;
        for (let i = 0; i < b.length; i++) dur += b.end(i) - b.start(i);
        if (dur >= BUFFER_PRECARGA - 0.25) s.hls.stopLoad();
      } catch (e) {}
    };
    s.hls.on(window.Hls.Events.FRAG_LOADED, check);
    s.hls.on(window.Hls.Events.BUFFER_APPENDED, check);
  }

  // nivel 1 = precarga (pocos segundos), 2 = reproducir
  async function asegurar(reel, nivel) {
    if (!reel || !capa) return null;
    const url = fuente(reel);
    if (!url) return null;
    let s = pool.get(reel.id);
    if (!s) {
      s = { el: crearVideo(reel.imagen_url || ''), hls: null, url, nivel: 0 };
      pool.set(reel.id, s);
      if (isHls(url)) {
        await loadHlsJs();
        if (!pool.has(reel.id)) return null;
        if (window.Hls && window.Hls.isSupported()) {
          s.hls = new window.Hls({
            maxBufferLength: nivel === 2 ? BUFFER_REPRODUCIR : BUFFER_PRECARGA,
            maxMaxBufferLength: nivel === 2 ? 30 : 10,
            autoStartLoad: true
          });
          s.hls.loadSource(url);
          s.hls.attachMedia(s.el);
        } else if (s.el.canPlayType('application/vnd.apple.mpegurl')) {
          s.el.src = url;
        }
      } else {
        s.el.src = url;
      }
    }

    if (!pool.has(reel.id)) return null;
    s.nivel = nivel;
    if (s.hls) {
      s.hls.config.maxBufferLength = nivel === 2 ? BUFFER_REPRODUCIR : BUFFER_PRECARGA;
      s.hls.config.maxMaxBufferLength = nivel === 2 ? 30 : 10;
      if (nivel === 2) s.hls.startLoad();
      else limitarPrecarga(s);
    }
    return s;
  }

  function activar(reel) {
    const activo = reel && pool.get(reel.id);
    for (const [id, s] of pool) {
      const on = id === (reel && reel.id);
      s.el.classList.toggle('activo', on);
      if (!on) {
        s.el.pause();
        s.el.muted = true;
      }
    }
    videoEl = activo ? activo.el : null;
    if (!videoEl) return;

    if (sonidoActivado) {
      videoEl.muted = false;
      videoEl.volume = 1;
      const p = videoEl.play();
      if (p && p.catch) p.catch(() => {});
      if (playBtnEl) playBtnEl.style.display = 'none';
      const ocultar = () => { if (posterEl) posterEl.style.opacity = '0'; };
      if (videoEl.readyState >= 2) ocultar();
      else videoEl.addEventListener('playing', ocultar, { once: true });
    } else {
      videoEl.muted = true;
      videoEl.pause();
      if (playBtnEl) playBtnEl.style.display = 'flex';
    }
  }

  function vecinosDe(i) {
    const n = reels.length;
    if (n < 2) return { next: null, prev: null };
    const next = reels[(i + 1) % n];
    const prev = reels[(i - 1 + n) % n];
    return { next, prev: prev && next && prev.id === next.id ? null : prev };
  }

  async function precargarVecinos() {
    if (soloPortadas()) return;
    const { next, prev } = vecinosDe(idx);
    const keep = new Set();
    if (reels[idx]) keep.add(reels[idx].id);
    if (next) {
      if (next.imagen_url) preloadImage(next.imagen_url);
      await asegurar(next, 1);
      keep.add(next.id);
    }
    if (prev) {
      if (prev.imagen_url) preloadImage(prev.imagen_url);
      await asegurar(prev, 1);
      keep.add(prev.id);
    }
    for (const id of [...pool.keys()]) {
      if (!keep.has(id)) liberar(id);
    }
  }

  function programarPrecarga() {
    if (precargaTimer) clearTimeout(precargaTimer);
    const v = videoEl;
    const arrancar = () => {
      precargaTimer = setTimeout(() => { precargarVecinos().catch(() => {}); }, 280);
    };
    if (v && !v.paused && v.readyState >= 2) {
      arrancar();
      return;
    }
    if (v) {
      if (v._onPlayingPrecarga) v.removeEventListener('playing', v._onPlayingPrecarga);
      v._onPlayingPrecarga = () => { v._onPlayingPrecarga = null; arrancar(); };
      v.addEventListener('playing', v._onPlayingPrecarga, { once: true });
    }
    // Si el usuario aún no da play, no esperamos para siempre: arranca a los 700 ms
    precargaTimer = setTimeout(() => { precargarVecinos().catch(() => {}); }, 700);
  }

  async function cargar() {
    try {
      const res = await fetch('/api/reels');
      reels = await res.json();
      idx = reels.findIndex(x => x.id === id);
      if (idx < 0) idx = 0;
      mostrar(idx);
    } catch (e) {}
  }

  async function mostrar(i) {
    if (reels.length === 0) return;
    const len = reels.length;
    idx = ((i % len) + len) % len;
    const r = reels[idx];
    const g = ++gen;
    titulo = r.titulo || '';
    descripcion = r.descripcion || '';
    imagenUrl = r.imagen_url || '';
    history.replaceState(null, '', '/reel/' + r.id);

    if (posterEl && imagenUrl) {
      posterEl.src = imagenUrl;
      posterEl.style.opacity = '1';
    }

    const s = await asegurar(r, 2);
    if (g !== gen) return;
    if (s && imagenUrl) s.el.poster = imagenUrl;
    activar(r);
    programarPrecarga();
  }

  function next() { mostrar(idx + 1); }
  function prev() { mostrar(idx - 1); }

  function onTouchStart(e) {
    touchStartY = e.changedTouches[0].screenY;
  }
  function onTouchEnd(e) {
    if (descExpandida) return; // leyendo la descripción: no cambiar de reel
    touchEndY = e.changedTouches[0].screenY;
    const diff = touchStartY - touchEndY;
    if (Math.abs(diff) > 50) {
      if (diff > 0) next();
      else prev();
    }
  }

  function play() {
    const v = videoEl;
    if (!v) return;
    sonidoActivado = true;
    v.muted = false;
    v.volume = 1;
    v.play();
    if (playBtnEl) playBtnEl.style.display = 'none';
    if (posterEl) posterEl.style.opacity = '0';
    programarPrecarga();
  }

  let avisoCompartir = '';
  let avisoTimer = null;

  function detener(e) {
    e.stopPropagation();
  }

  function mostrarAviso(msg) {
    avisoCompartir = msg;
    if (avisoTimer) clearTimeout(avisoTimer);
    avisoTimer = setTimeout(() => { avisoCompartir = ''; }, 2200);
  }

  async function compartir(e) {
    e.preventDefault();
    e.stopPropagation();
    const r = reels[idx] || {};
    const rid = r.id || id;
    if (!rid) return;
    const url = 'https://atodocontrol.co/reel/' + rid;
    const title = (r.titulo || titulo || 'A Todo Control').trim();
    const text = ((r.descripcion || descripcion || title) || '').trim();

    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        mostrarAviso('Enlace copiado');
        return;
      }
    } catch (err) {}

    const wa = 'https://wa.me/?text=' + encodeURIComponent((title ? title + '\n' : '') + url);
    window.open(wa, '_blank', 'noopener');
  }

  onMount(() => {
    if (imagenUrl) preloadImage(imagenUrl);
    cargar();
  });

  onDestroy(() => {
    if (avisoTimer) clearTimeout(avisoTimer);
    if (precargaTimer) clearTimeout(precargaTimer);
    liberarTodos();
  });
</script>

<div class="reel-box" class:desc-abierta={descExpandida} on:touchstart={onTouchStart} on:touchend={onTouchEnd}>
  {#if imagenUrl}
    <img bind:this={posterEl} class="reel-poster-bg" src={imagenUrl} alt="" />
  {/if}
  <div class="reel-vids" bind:this={capa}></div>
  <button bind:this={playBtnEl} class="play-btn" on:click={play}>▶</button>

  <div class="reel-bottom">
    <div class="reel-info">
      <a href="/" class="reel-logo-link">
        <img src="/logo2.png" alt="A Todo Control" class="reel-logo" />
      </a>
      <div>
        <div class="reel-nombre">A Todo Control</div>
        <div class="reel-tag">Reel</div>
      </div>
    </div>
    <div class="reel-texto">
      <div class="reel-titulo">{titulo}</div>
      <div class="reel-desc"><DescripcionVerMas texto={descripcion} {titulo} bind:expandido={descExpandida} /></div>
    </div>
  </div>

  <div class="reel-acciones">
    {#key reelIdActual}<BotonMeGusta reelId={reelIdActual} size="lg" variante="columna" />{/key}
    <button
      type="button"
      class="reel-share"
      aria-label="Compartir"
      on:click={compartir}
      on:touchstart={detener}
      on:touchend={detener}
      on:mousedown={detener}
      on:mouseup={detener}
      on:pointerdown={detener}
    >
      <svg class="reel-share-ico" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        <path d="M16 8l-4-6-4 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M12 2v13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      </svg>
      <span>Compartir</span>
    </button>
  </div>

  {#if avisoCompartir}
    <div class="reel-toast" role="status">{avisoCompartir}</div>
  {/if}
</div>

<style>
  .reel-box { position: relative; height: 100%; width: 100%; background: #000; touch-action: pan-y; }
  .reel-box.desc-abierta .reel-bottom { z-index: 20; }
  .reel-poster-bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    z-index: 1;
    transition: opacity .3s;
  }
  .reel-vids { position: absolute; inset: 0; z-index: 2; }
  .reel-vids :global(.reel-vid) {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
    pointer-events: none;
  }
  .reel-vids :global(.reel-vid.activo) { opacity: 1; }
  .play-btn {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 72px;
    height: 72px;
    border-radius: 50%;
    background: rgba(0,0,0,.5);
    color: #fff;
    font-size: 28px;
    border: none;
    cursor: pointer;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: center;
    padding-left: 4px;
  }
  .reel-bottom {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 72px;
    padding: 16px;
    background: linear-gradient(transparent, rgba(0,0,0,.7));
    color: #fff;
    z-index: 5;
  }
  .reel-info { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
  .reel-logo { width: 32px; height: 32px; border-radius: 50%; object-fit: cover; }
  .reel-nombre { font-weight: 600; font-size: 14px; }
  .reel-tag { background: #e11d48; color: #fff; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 4px; display: inline-block; margin-top: 2px; letter-spacing: .5px; }
  .reel-titulo { font-weight: 700; font-size: 15px; margin-bottom: 4px; }
  .reel-desc { font-size: 13px; opacity: .9; }
  .reel-acciones {
    position: absolute;
    right: 10px;
    bottom: 96px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
    z-index: 6;
  }
  .reel-share {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    background: none;
    border: none;
    color: #fff;
    cursor: pointer;
    padding: 0;
    min-width: 44px;
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
    filter: drop-shadow(0 1px 3px rgba(0,0,0,.55));
  }
  .reel-share-ico {
    width: 32px;
    height: 32px;
  }
  .reel-share span {
    font-size: 11px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: .02em;
    text-shadow: 0 1px 4px rgba(0,0,0,.7);
  }
  .reel-share:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
  .reel-toast {
    position: absolute;
    left: 50%;
    bottom: 28px;
    transform: translateX(-50%);
    background: rgba(0,0,0,.82);
    color: #fff;
    font-size: 14px;
    font-weight: 600;
    padding: 8px 16px;
    border-radius: 999px;
    z-index: 30;
    pointer-events: none;
    white-space: nowrap;
    box-shadow: 0 2px 10px rgba(0,0,0,.4);
  }
</style>
