<script>
  // Botón de "me gusta" reutilizable (corazón + contador + animación).
  //  reelId        id del reel (uuid)
  //  initialCount  si se da, no se consulta el conteo al montar
  //  initialLiked  estado inicial (junto con initialCount)
  //  size          'sm' | 'md' | 'lg'
  //  variante      'pastilla' (carrusel) | 'columna' (barra del reproductor)
  //  mostrarContador  muestra u oculta el número
  import { onMount } from 'svelte';
  import { obtenerEstado, fijarMeGusta, guardarSoloLocal } from '../lib/meGusta.js';

  export let reelId;
  export let initialCount = undefined;
  export let initialLiked = false;
  export let size = 'md';
  export let variante = 'pastilla';
  export let mostrarContador = true;

  let count = initialCount === undefined ? 0 : initialCount;
  let liked = !!initialLiked;
  let animando = false;
  let ocupado = false;
  let aviso = false;
  let reelActual = reelId;
  let montado = false;
  let animTimer = null;

  async function cargar(id) {
    const est = await obtenerEstado(id);
    if (id !== reelId) return; // el reel cambió mientras cargaba
    count = est.count;
    liked = est.liked;
  }

  onMount(() => {
    montado = true;
    if (initialCount === undefined && reelId) cargar(reelId);
    return () => { if (animTimer) clearTimeout(animTimer); };
  });

  // Si el mismo botón pasa a otro reel, se vuelve a cargar
  $: if (montado && reelId !== reelActual) {
    reelActual = reelId;
    liked = false;
    count = 0;
    if (reelId) cargar(reelId);
  }

  function formato(n) {
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace('.0', '') + ' M';
    if (n >= 1000) return (n / 1000).toFixed(1).replace('.0', '') + ' k';
    return String(n);
  }

  async function alternar(e) {
    // El toque no debe abrir el reel, pausar ni mover el carrusel
    e.preventDefault();
    e.stopPropagation();
    if (!reelId || ocupado) return;
    ocupado = true;

    const antesLiked = liked;
    const antesCount = count;
    liked = !antesLiked;
    count = Math.max(0, antesCount + (liked ? 1 : -1));
    animando = false;
    if (liked) {
      requestAnimationFrame(() => {
        animando = true;
        if (animTimer) clearTimeout(animTimer);
        animTimer = setTimeout(() => (animando = false), 500);
      });
    }

    try {
      const r = await fijarMeGusta(reelId, liked);
      if (r.disponible) {
        liked = r.liked;
        count = r.count;
      } else {
        // Sin base de datos todavía: queda guardado solo en este dispositivo
        guardarSoloLocal(reelId, liked, count);
      }
    } catch (err) {
      // Error real: se deshace el cambio
      liked = antesLiked;
      count = antesCount;
      aviso = true;
      setTimeout(() => (aviso = false), 1800);
    } finally {
      ocupado = false;
    }
  }

  function detener(e) {
    e.stopPropagation();
  }
</script>

<button
  type="button"
  class="mg mg-{size} mg-{variante}"
  class:activo={liked}
  class:error={aviso}
  aria-pressed={liked}
  aria-label={liked ? 'Quitar me gusta' : 'Me gusta'}
  on:click={alternar}
  on:touchstart={detener}
  on:touchend={detener}
  on:mousedown={detener}
  on:mouseup={detener}
  on:pointerdown={detener}
>
  <svg class="mg-corazon" class:pop={animando} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 2.8 5 6.2 5c2 0 3.5 1.1 4.3 2.4h3C14.3 6.1 15.8 5 17.8 5c3.4 0 5.3 3.4 3.8 6.8C19.5 16.4 12 21 12 21z" />
  </svg>
  {#if mostrarContador}<span class="mg-n">{formato(count)}</span>{/if}
</button>

<style>
  .mg {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: rgba(0,0,0,.45);
    color: #fff;
    border: none;
    border-radius: 999px;
    cursor: pointer;
    font-weight: 700;
    line-height: 1;
    padding: 5px 9px;
    -webkit-tap-highlight-color: transparent;
    text-shadow: 0 1px 3px rgba(0,0,0,.5);
    touch-action: manipulation;
    transition: background .2s;
  }
  .mg-sm { font-size: 11px; padding: 4px 7px; gap: 4px; }
  .mg-md { font-size: 13px; }
  .mg-lg { font-size: 16px; padding: 8px 13px; gap: 7px; }
  .mg-corazon {
    width: 1.5em;
    height: 1.5em;
    fill: transparent;
    stroke: #fff;
    stroke-width: 2;
    stroke-linejoin: round;
    transition: fill .2s, stroke .2s;
    transform-origin: center;
  }
  .activo .mg-corazon { fill: #ff2d55; stroke: #ff2d55; }
  .mg-corazon.pop { animation: mg-pop .45s ease; }
  .error { background: rgba(190,18,60,.75); }
  .mg:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
  @keyframes mg-pop {
    0% { transform: scale(1); }
    35% { transform: scale(1.5); }
    65% { transform: scale(.9); }
    100% { transform: scale(1); }
  }
  @media (prefers-reduced-motion: reduce) {
    .mg-corazon.pop { animation: none; }
  }

  /* Columna: mismo lenguaje visual que el botón de compartir (icono + cifra debajo) */
  .mg-columna {
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    background: transparent;
    border-radius: 0;
    padding: 0;
    min-width: 44px;
    filter: drop-shadow(0 1px 3px rgba(0,0,0,.55));
  }
  .mg-columna .mg-corazon {
    width: 32px;
    height: 32px;
    stroke-width: 1.8;
  }
  .mg-columna.mg-lg .mg-corazon {
    width: 32px;
    height: 32px;
  }
  .mg-columna .mg-n {
    font-size: 12px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: .02em;
    text-shadow: 0 1px 4px rgba(0,0,0,.7);
  }
  .mg-columna.error { background: transparent; filter: drop-shadow(0 0 6px rgba(190,18,60,.9)); }
</style>
