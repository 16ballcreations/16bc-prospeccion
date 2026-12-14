/**
 * middleware/puerta.ts — la puerta del panel, registrada con
 * `addMiddleware({ order: 'pre' })`. Corre ANTES que el middleware del sitio.
 *
 *   1. Antes de `next()`: `pasarPuerta`. Si corta, la página del panel ni se
 *      renderiza. Para cualquier ruta fuera del panel devuelve `null` al
 *      instante y no cuesta nada.
 *   2. Después de `next()`, solo en rutas del panel: `no-store`, `noindex` y
 *      la cookie renovada. Sobre la respuesta ya hecha, para que ninguna
 *      página tenga que acordarse.
 */

import { defineMiddleware } from 'astro:middleware';
import { pasarPuerta, esRutaDelPanel, cabecerasPanel } from '../nucleo/puerta';

export const onRequest = defineMiddleware(async (context, next) => {
  /* En el build, las páginas prerenderizadas del sitio pasan por aquí: no son
     del panel (el panel nunca se prerenderiza) y no hay nada que hacer. */
  if (context.isPrerendered) return next();

  const corte = await pasarPuerta(context.request, context.url, context.locals);
  if (corte) return corte;

  const respuesta = await next();
  if (!esRutaDelPanel(context.url.pathname)) return respuesta;

  const cabeceras = new Headers(respuesta.headers);
  for (const [k, v] of Object.entries(cabecerasPanel())) cabeceras.set(k, v);
  const renovada = (context.locals as { cookieRenovada?: string }).cookieRenovada;
  if (renovada) cabeceras.append('Set-Cookie', renovada);
  return new Response(respuesta.body, {
    status: respuesta.status,
    statusText: respuesta.statusText,
    headers: cabeceras,
  });
});
