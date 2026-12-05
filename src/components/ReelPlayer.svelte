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
  let reels = [];
  let idx = 0;
  let hls = null;
  const preloadedImages = {};
  let touchStartY = 0;
  let touchEndY = 0;
  let sonidoActivado = false;
  let descExpandida = false;
  // Reel que se está viendo (cambia al deslizar; `id` solo es el inicial)
  $: reelIdActual = (reels[idx] && reels[idx].id) || id;

  function isHls(url) {
    return url && url.includes('.m3u8');
  }

  function preloadImage(url) {
    if (!url || preloadedImages[url]) return;
    const img = new Image();
    img.src = url;
    preloadedImages[url] = img;
  }

  function destroyHls() {
    if (hls) {
      hls.destroy();
      hls = null;
    }
  }

  async function loadHlsJs() {
    if (window.Hls) return;
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.15/dist/hls.min.js';
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  async function attachSource(url) {
    if (!videoEl || !url) return;
    destroyHls();
    videoEl.removeAttribute('src');
    videoEl.load();

    if (isHls(url)) {
      await loadHlsJs();
      if (window.Hls && window.Hls.isSupported()) {
        hls = new window.Hls({ maxBufferLength: 15, maxMaxBufferLength: 30 });
        hls.loadSource(url);
        hls.attachMedia(videoEl);
        hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
          if (sonidoActivado) videoEl.play().catch(() => {});
        });
      } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
        videoEl.src = url;
      }
    } else {
      videoEl.src = url;
    }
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
    titulo = r.titulo || '';
    descripcion = r.descripcion || '';
    imagenUrl = r.imagen_url || '';
    history.replaceState(null, '', '/reel/' + r.id);

    if (posterEl && imagenUrl) {
      posterEl.src = imagenUrl;
      posterEl.style.opacity = '1';
    }

    const src = r.hls_url || r.video_url || '';
    await attachSource(src);
    if (videoEl) videoEl.poster = imagenUrl;

    if (sonidoActivado && videoEl) {
      videoEl.muted = false;
      videoEl.volume = 1;
      videoEl.play().catch(() => {});
      if (playBtnEl) playBtnEl.style.display = 'none';
    } else if (videoEl) {
      videoEl.muted = true;
      videoEl.pause();
      if (playBtnEl) playBtnEl.style.display = 'flex';
    }

    const next = reels[(idx + 1) % len];
    const prev = reels[(idx - 1 + len) % len];
    if (next?.imagen_url) preloadImage(next.imagen_url);
    if (prev?.imagen_url) preloadImage(prev.imagen_url);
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
    if (!videoEl) return;
    sonidoActivado = true;
    videoEl.muted = false;
    videoEl.volume = 1;
    videoEl.play();
    if (playBtnEl) playBtnEl.style.display = 'none';
    if (posterEl) posterEl.style.opacity = '0';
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
    destroyHls();
  });
</script>

<div class="reel-box" class:desc-abierta={descExpandida} on:touchstart={onTouchStart} on:touchend={onTouchEnd}>
  {#if imagenUrl}
    <img bind:this={posterEl} class="reel-poster-bg" src={imagenUrl} alt="" />
  {/if}
  <video bind:this={videoEl} playsinline loop preload="auto" muted poster={imagenUrl}></video>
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
  video { width: 100%; height: 100%; object-fit: cover; position: relative; z-index: 2; }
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
