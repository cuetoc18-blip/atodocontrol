<script>
  import { onMount, onDestroy } from 'svelte';
  import BotonMeGusta from './BotonMeGusta.svelte';

  // Si la página ya trae los reels (SSR) se usan de una vez; si no, se piden a /api/reels
  export let initialReels = null;

  let reels = Array.isArray(initialReels) ? initialReels : [];
  let loading = !Array.isArray(initialReels);
  let error = null;
  let container;
  let autoTimer = null;
  let iniciado = false;
  let obs = null;

  // Estado por reel: { hls, nivel } — nivel: 0 = solo portada, 1 = precargado, 2 = reproduciendo
  let items = [];
  let ctrl = [];
  const visibles = new Set();
  let ancla = { lo: 0, hi: 0 }; // última ventana visible conocida (al inicio: el primer reel)

  onMount(async () => {
    if (!loading) return;
    try {
      const res = await fetch('/api/reels');
      const data = await res.json();
      reels = data || [];
    } catch (e) {
      error = 'No se pudieron cargar los reels';
    } finally {
      loading = false;
    }
  });

  function esHls(url) {
    return !!url && url.includes('.m3u8');
  }

  // Ahorro de datos o conexión lenta: solo portadas, sin descargar video
  function soloPortadas() {
    const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!c) return false;
    return !!c.saveData || /(^|-)2g$/.test(c.effectiveType || '');
  }

  function cargarHlsJs() {
    if (window.Hls) return Promise.resolve();
    if (!window.__hlsJsPromise) {
      window.__hlsJsPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.15/dist/hls.min.js';
        s.onload = resolve;
        s.onerror = reject;
        document.head.appendChild(s);
      });
    }
    return window.__hlsJsPromise;
  }

  const BUFFER_PRECARGA = 3;   // segundos: manifiesto + primer segmento
  const BUFFER_REPRODUCIR = 10;

  // Pone el video en el nivel pedido (0 portada, 1 precarga, 2 reproducir) de forma idempotente
  function aplicarNivel(i, nivel) {
    const item = items[i];
    const reel = reels[i];
    if (!item || !reel) return;
    const v = item.querySelector('video');
    if (!v) return;
    const c = ctrl[i] || (ctrl[i] = { hls: null, nivel: 0, cargado: false });

    if (nivel === 0) {
      if (c.cargado) liberar(i, v);
      return;
    }

    const url = reel.video_url;
    if (!url) return;

    if (!c.cargado) {
      c.cargado = true;
      v.preload = 'auto';
      if (esHls(url)) {
        if (v.canPlayType('application/vnd.apple.mpegurl')) {
          v.src = url;
        } else {
          cargarHlsJs().then(() => {
            // pudo liberarse mientras cargaba el script
            if (!c.cargado || c.hls || !window.Hls || !window.Hls.isSupported()) return;
            c.hls = new window.Hls({
              maxBufferLength: c.nivel === 2 ? BUFFER_REPRODUCIR : BUFFER_PRECARGA,
              maxMaxBufferLength: 20
            });
            c.hls.loadSource(url);
            c.hls.attachMedia(v);
          }).catch(() => {});
        }
      } else {
        v.src = url;
      }
    }

    c.nivel = nivel;
    if (c.hls) c.hls.config.maxBufferLength = nivel === 2 ? BUFFER_REPRODUCIR : BUFFER_PRECARGA;
    if (nivel === 2) v.play().catch(() => {});
    else v.pause();
  }

  // Libera hls.js y el video para ahorrar memoria y red; vuelve a verse la portada
  function liberar(i, v) {
    const c = ctrl[i];
    if (!c) return;
    if (c.hls) { c.hls.destroy(); c.hls = null; }
    v.pause();
    v.removeAttribute('src');
    v.preload = 'none';
    v.load();
    v.classList.remove('listo');
    c.cargado = false;
    c.nivel = 0;
  }

  // Decide qué reels se precargan según la ventana visible
  function actualizar() {
    if (!items.length) return;
    const n = items.length;
    if (visibles.size) {
      const arr = [...visibles];
      ancla = { lo: Math.min(...arr), hi: Math.max(...arr) };
    }
    const lleva = soloPortadas();
    const siguiente = (ancla.hi + 1) % n;
    for (let i = 0; i < n; i++) {
      let nivel = 0;
      if (!lleva) {
        if (visibles.has(i)) nivel = 2;                              // se ve: reproduce
        else if (i >= ancla.lo && i <= ancla.hi) nivel = 1;          // dentro de la ventana, fuera de pantalla
        else if (i === siguiente) nivel = 1;                         // el que sigue: precarga
        else if ((i === ancla.lo - 1 || i === ancla.lo - 2) && ctrl[i] && ctrl[i].cargado) nivel = ctrl[i].nivel || 1; // recién pasados: se conservan
      }
      aplicarNivel(i, nivel);
    }
  }

  function iniciar() {
    iniciado = true;
    items = Array.from(container.querySelectorAll('.reel-item'));

    obs = new IntersectionObserver((entries) => {
      entries.forEach(e => {
        const i = items.indexOf(e.target);
        if (i < 0) return;
        if (e.isIntersecting) visibles.add(i); else visibles.delete(i);
      });
      actualizar();
    }, { threshold: 0.5 });
    items.forEach(item => obs.observe(item));

    // Arranque inmediato: primer reel (manifiesto + primer segmento) y el siguiente, sin esperar al scroll
    actualizar();

    if (items.length > 1) {
      let current = 0;
      autoTimer = setInterval(() => {
        current = (current + 1) % items.length;
        container.scrollTo({ left: items[current].offsetLeft - container.offsetLeft, behavior: 'smooth' });
      }, 4000);
    }
  }

  function goTo(id) {
    if (id) window.location.href = '/reel/' + id;
  }

  $: if (container && reels.length && !iniciado) iniciar();

  onDestroy(() => {
    if (autoTimer) clearInterval(autoTimer);
    if (obs) obs.disconnect();
    ctrl.forEach(c => { if (c && c.hls) c.hls.destroy(); });
  });
</script>

{#if loading}
  <p class="msg">Cargando reels...</p>
{:else if error}
  <p class="msg">{error}</p>
{:else if !reels.length}
  <p class="msg">No hay reels</p>
{:else}
  <div class="reels-container" bind:this={container}>
    {#each reels as reel, i (reel.id)}
      <div class="reel-item" on:click={() => goTo(reel.id)}>
        <div class="reel-thumb">
          {#if reel.imagen_url}
            <img src={reel.imagen_url} alt="" class="reel-poster" loading={i === 0 ? 'eager' : 'lazy'} fetchpriority={i === 0 ? 'high' : 'auto'} decoding="async" />
          {/if}
          <video muted playsinline loop preload="none" poster={i === 0 ? (reel.imagen_url || '') : ''} on:playing={(e) => e.currentTarget.classList.add('listo')}></video>
          <div class="reel-play">▶</div>
          <div class="reel-like-pos"><BotonMeGusta reelId={reel.id} size="sm" /></div>
        </div>
        <p class="reel-title">{reel.titulo || ''}</p>
      </div>
    {/each}
  </div>
{/if}

<style>
  .msg {
    color: #64748b;
    text-align: center;
    padding: 20px 0;
  }
  .reels-container {
    display: flex;
    gap: 10px;
    overflow-x: auto;
    padding: 8px 0 16px;
    -webkit-overflow-scrolling: touch;
    scroll-snap-type: x mandatory;
  }
  .reel-item {
    flex: 0 0 140px;
    width: 140px;
    min-width: 140px;
    max-width: 140px;
    scroll-snap-align: start;
    cursor: pointer;
  }
  .reel-thumb {
    width: 140px;
    height: 249px;
    background: #111;
    border-radius: 12px;
    position: relative;
    overflow: hidden;
  }
  .reel-thumb .reel-poster {
    width: 100%;
    height: 100%;
    object-fit: cover;
    position: absolute;
    top: 0;
    left: 0;
    z-index: 1;
  }
  .reel-thumb video {
    width: 100%;
    height: 100%;
    object-fit: cover;
    position: absolute;
    top: 0;
    left: 0;
    z-index: 2;
    opacity: 0;
    transition: opacity .3s;
  }
  .reel-thumb :global(video.listo) {
    opacity: 1;
  }
  .reel-play {
    position: absolute;
    width: 40px;
    height: 40px;
    background: rgba(0,0,0,.6);
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 16px;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 3;
    pointer-events: none;
  }
  .reel-like-pos {
    position: absolute;
    right: 6px;
    bottom: 6px;
    z-index: 4;
  }
  .reel-title {
    margin: 10px 0 0;
    font-size: 0.95rem;
    font-weight: 700;
    color: #111;
    line-height: 1.35;
  }
</style>
