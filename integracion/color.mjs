/**
 * color.mjs — el acento del cliente, comprobado antes de pintarse.
 *
 * El sitio da UN color (`marca.acento`). El panel lo usa de tres formas y cada
 * una pide un contraste distinto:
 *
 *   1. Relleno de botón con texto encima → `tintaSobreAcento` (negro o blanco,
 *      el que más contraste dé sobre el acento).
 *   2. Texto sobre el fondo oscuro del panel (la palabra «Panel», la cifra de
 *      un aviso, la pestaña activa) → `acentoTexto`, que es el acento tal cual
 *      si llega a 4,5:1 y, si no, el acento aclarado lo justo hasta llegar.
 *   3. Línea o borde → `color-mix` en el CSS, sin requisito de contraste.
 *
 * Así un cliente con un acento oscuro (un rojo de marca, un azul marino) tiene
 * un panel legible sin que nadie tenga que acordarse de elegir otro color, y
 * el aviso de la integración dice qué se ajustó.

 */

/** El fondo del panel (`--p-fondo` en estilos/_tokens.scss). Si cambia allí, cambia aquí. */
export const FONDO_PANEL = '#141517';
/** La tarjeta del panel (`--p-tarjeta`). El acento se pinta también sobre ella. */
export const TARJETA_PANEL = '#1c1d20';

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function esHex(valor) {
  return typeof valor === 'string' && HEX.test(valor.trim());
}

/** '#abc' o '#aabbcc' → [r, g, b] en 0..255. */
export function aRgb(hex) {
  let h = hex.trim().slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

export function aHex([r, g, b]) {
  return `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;
}

/** Luminancia relativa de WCAG 2.x. */
export function luminancia(hex) {
  const [r, g, b] = aRgb(hex).map((n) => {
    const c = n / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contraste(a, b) {
  const [l1, l2] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Mezcla `hex` con blanco en la proporción `t` (0 = igual, 1 = blanco). */
function aclarar(hex, t) {
  return aHex(aRgb(hex).map((n) => n + (255 - n) * t));
}

/**
 * Lo que el panel necesita del acento. Nunca lanza con un hex válido.
 *
 * @param {string} acento
 */
export function derivarAcento(acento) {
  const hex = aHex(aRgb(acento));
  const tintaSobreAcento = contraste(hex, '#111111') >= contraste(hex, '#ffffff') ? '#111111' : '#ffffff';

  /* El peor de los dos fondos sobre los que se pinta el acento como texto. */
  const legible = (c) => Math.min(contraste(c, FONDO_PANEL), contraste(c, TARJETA_PANEL)) >= 4.5;
  let acentoTexto = hex;
  let ajustado = false;
  for (let t = 0.05; !legible(acentoTexto) && t <= 1; t += 0.05) {
    acentoTexto = aclarar(hex, t);
    ajustado = true;
  }

  return {
    acento: hex,
    acentoTexto,
    tintaSobreAcento,
    ajustado,
    contrasteTexto: Number(Math.min(contraste(acentoTexto, FONDO_PANEL), contraste(acentoTexto, TARJETA_PANEL)).toFixed(2)),
    contrasteBoton: Number(contraste(hex, tintaSobreAcento).toFixed(2)),
  };
}
