/**
 * ruta.ts — enlaces dentro del sitio, respetando `base` de Astro.
 *
 * Las rutas del panel van SIN barra final, igual que las registra la
 * integración.
 */

import config from 'virtual:panel/config';

const base = (): string => (import.meta.env?.BASE_URL ?? '/').replace(/\/$/, '');

/** '/admin/prospectos' → '<base>/admin/prospectos'. */
export function ruta(camino: string): string {
  const limpio = camino.startsWith('/') ? camino : `/${camino}`;
  return `${base()}${limpio}` || '/';
}

/** Una ruta del panel: rutaPanel('/prospectos') → '/admin/prospectos'. */
export function rutaPanel(sub = ''): string {
  return ruta(`${config.panel.prefijo}${sub}`);
}

/** El prefijo del panel, ya con `base`: lo que la puerta compara. */
export function prefijoPanel(): string {
  return rutaPanel('');
}
