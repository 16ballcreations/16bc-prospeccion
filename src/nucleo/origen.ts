/**
 * origen.ts — la comprobación de `Origin` en todo POST del panel.
 *
 * Cinturón y tirantes con `SameSite=Strict`: esa la aplica EL NAVEGADOR, esta
 * EL SERVIDOR, y el JavaScript de una página no puede cambiar `Origin`.
 *
 *   - Se compara contra el origen de la PROPIA petición, no contra una lista:
 *     vale igual en localhost, en workers.dev y en el dominio, sin una lista
 *     blanca que alguien tenga que acordarse de ampliar.
 *   - SIN `Origin` SE RECHAZA. Todo navegador actual lo manda en un POST; no
 *     mandarlo no puede ser un bypass.
 *   - `Referer` no se usa como respaldo: se puede suprimir desde la página
 *     atacante.
 */

/** ¿Viene este POST de nuestro propio sitio? */
export function origenValido(peticion: Request, url: URL): boolean {
  const origen = peticion.headers.get('Origin');
  if (!origen) return false;
  try {
    /* Normalizado: `https://x.co` y `https://x.co:443` son el mismo origen. */
    return new URL(origen).origin === url.origin;
  } catch {
    /* Incluye el literal "null" de un iframe con sandbox. */
    return false;
  }
}

/** 403 en texto plano, sin pintar el panel y sin cachear. */
export function respuestaOrigenAjeno(): Response {
  return new Response('Petición rechazada: origen no válido.\n', {
    status: 403,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}
