<script>
  // Descripción de un reel con "ver más" / "ver menos".
  //  texto     descripción completa
  //  titulo    (opcional) se repite arriba del texto al expandir
  //  limite    caracteres a partir de los cuales se recorta
  //  expandido enlazable (bind:expandido) para que el padre pause lo que necesite
  import { onDestroy } from 'svelte';

  export let texto = '';
  export let titulo = '';
  export let limite = 90;
  export let expandido = false;

  $: completo = (texto || '').trim();
  $: largo = completo.length > limite;
  $: corto = largo ? recortar(completo, limite) : completo;
  // Si cambia el reel, vuelve a quedar recogido
  let anterior = (texto || '').trim();
  $: if (completo !== anterior) { anterior = completo; expandido = false; }

  function recortar(t, max) {
    const base = t.slice(0, max);
    const espacio = base.lastIndexOf(' ');
    return (espacio > max * 0.6 ? base.slice(0, espacio) : base).replace(/[\s.,;:!?-]+$/, '') + '…';
  }

  function abrir(e) {
    e.stopPropagation();
    expandido = true;
  }
  function cerrar(e) {
    if (e) e.stopPropagation();
    expandido = false;
  }
  function tecla(e) {
    if (e.key === 'Escape' && expandido) cerrar();
  }
  function detener(e) {
    e.stopPropagation();
  }

  onDestroy(() => { expandido = false; });
</script>

<svelte:window on:keydown={tecla} />

{#if completo}
  <div class="dvm">
    <span class="dvm-texto">{corto}</span>
    {#if largo}
      <button type="button" class="dvm-btn" on:click={abrir} on:touchstart={detener} on:touchend={detener}>ver más</button>
    {/if}
  </div>
{/if}

{#if expandido}
  <!-- Fondo oscuro: tocar fuera del texto lo cierra. La parte de arriba queda transparente para ver la imagen -->
  <div class="dvm-fondo" on:click={cerrar} on:touchstart={detener} on:touchend={detener} role="presentation">
    <div class="dvm-panel" on:click={detener} role="dialog" aria-label="Descripción del reel" tabindex="-1">
      {#if titulo}<div class="dvm-titulo">{titulo}</div>{/if}
      <div class="dvm-scroll">{completo}</div>
      <button type="button" class="dvm-btn dvm-cerrar" on:click={cerrar}>ver menos</button>
    </div>
  </div>
{/if}

<style>
  .dvm {
    font-size: 13px;
    line-height: 1.4;
    opacity: .95;
    /* nunca más de 2 líneas cuando está recogido */
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .dvm-btn {
    background: none;
    border: none;
    padding: 0 0 0 4px;
    color: #fff;
    font-weight: 700;
    font-size: 13px;
    cursor: pointer;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .dvm-fondo {
    position: fixed;
    inset: 0;
    z-index: 10000;
    display: flex;
    align-items: flex-end;
    background: linear-gradient(to top, rgba(0,0,0,.94) 0%, rgba(0,0,0,.86) 40%, rgba(0,0,0,.35) 62%, rgba(0,0,0,0) 78%);
    color: #fff;
    cursor: default;
  }
  .dvm-panel {
    width: 100%;
    max-width: 480px;
    margin: 0 auto;
    box-sizing: border-box;
    padding: 16px 18px calc(18px + env(safe-area-inset-bottom, 0px));
    display: flex;
    flex-direction: column;
    gap: 8px;
    /* el texto ocupa como máximo ~45% de la pantalla: la imagen sigue visible */
    max-height: 45vh;
  }
  .dvm-titulo { font-weight: 700; font-size: 15px; line-height: 1.3; }
  .dvm-scroll {
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    font-size: 14px;
    line-height: 1.5;
    white-space: pre-line;
    min-height: 0;
    padding-right: 4px;
  }
  .dvm-cerrar { align-self: flex-start; padding: 6px 0; }
</style>
