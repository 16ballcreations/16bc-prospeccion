/**
 * puerta.ts — LA ÚNICA PUERTA DEL PANEL.
 *
 * DÓNDE ESTÁ Y POR QUÉ AHÍ
 * ===========================================================================
 * La llama `src/middleware/puerta.ts`, que la integración registra con
 * `addMiddleware({ order: 'pre' })`: corre para TODA petición antes de
 * resolver la ruta. No es una comprobación que cada página tenga que acordarse
 * de hacer: una ruta nueva bajo el prefijo
 * queda protegida el día que se registran, sin escribir una línea de
 * autenticación.
 *
 * TRES PROPIEDADES QUE SE PUEDEN COMPROBAR (pruebas/probar-puerta.mjs y
 * `npm run verificar-puerta`):
 *
 *   1. El criterio es por PREFIJO, no una lista de rutas. Una subruta nueva,
 *      o una que no existe, da el mismo «a entrar».
 *   2. Toda ruta del panel se registra con `prerender: false`. Si una se
 *      prerenderizara, el borde la serviría como fichero sin pasar por aquí.
 *   3. Solo `/entrar` no exige sesión.
 *
 * SIN SECRETO, FALLA CERRADO: 503 con la instrucción, nunca un panel abierto.
 */

import config from 'virtual:panel/config';
import { baseDeDatos, secreto, mensaje } from './entorno';
import { idDeLaPeticion, sesionValida, renovarSiHaceFalta, type Sesion } from './sesion';
import { origenValido, respuestaOrigenAjeno } from './origen';
import { prefijoPanel } from './ruta';

/** El nombre del secreto, uno solo y en un sitio. */
export const SECRETO = config.bindings.secreto;

/**
 * Las ÚNICAS rutas del panel que no exigen sesión. Cada entrada es un agujero
 * en la puerta: añadir una debería costar una discusión. `/salir` NO está:
 * cerrar sesión exige tener una (y `Origin`), o cualquier página podría
 * cerrarle la sesión a quien lo usa desde fuera.
 */
const SIN_SESION = ['/entrar'];

/** ¿Es esta ruta del panel? `/admin`, `/admin/` y `/admin/x` sí; `/administrar` no. */
export function esRutaDelPanel(camino: string): boolean {
  const p = prefijoPanel();
  return camino === p || camino.startsWith(`${p}/`);
}

const sinBarra = (camino: string) => (camino.length > 1 && camino.endsWith('/') ? camino.slice(0, -1) : camino);

/** Cabeceras de TODA respuesta del panel. */
export function cabecerasPanel(extra?: Record<string, string>): Record<string, string> {
  return {
    /* Nunca en caché: en una compartida es una fuga de datos, y en la del
       navegador es lo que hace que «atrás» enseñe el panel tras salir. */
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    /* En la cabecera y no solo en el <meta>: cubre también lo que no es HTML
       (un 403, una redirección). El <meta> también está, en el layout. */
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Referrer-Policy': 'same-origin',
    ...extra,
  };
}

export interface ContextoPanel {
  sesion: Sesion;
}

/** Redirección a entrar, conservando a dónde iba. `volver` se valida al usarlo. */
function aEntrar(url: URL): Response {
  const p = prefijoPanel();
  const destino = new URL(`${p}/entrar`, url.origin);
  const volver = url.pathname + url.search;
  if (volver !== `${p}/entrar` && esRutaDelPanel(url.pathname)) destino.searchParams.set('volver', volver);
  return new Response(null, { status: 303, headers: cabecerasPanel({ Location: destino.pathname + destino.search }) });
}

function faltaElSecreto(): Response {
  console.error(`[panel] ${SECRETO} no está declarado: el panel NO se abre.`);
  return new Response(
    'El panel no está configurado todavía.\n\n' +
      `Falta el secreto ${SECRETO}. Para declararlo:\n` +
      '  npm run hash-clave                       (genera la clave y su hash)\n' +
      `  npx wrangler secret put ${SECRETO}       (en producción)\n` +
      `  ${SECRETO}='...' en .dev.vars            (en local, entre comillas simples)\n`,
    {
      status: 503,
      headers: cabecerasPanel({ 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '300' }),
    },
  );
}

/**
 * LA PUERTA. Devuelve una `Response` para cortar, o `null` para dejar pasar.
 * Lo más barato y general primero, para que nada que se vaya a rechazar cueste
 * una consulta:
 *
 *   1. ¿Es del panel?          si no, no es asunto de esta función.
 *   2. ¿Hay secreto?           si no, 503, antes de tocar la base.
 *   3. ¿POST con Origin malo?  403, también en /entrar (sin esto, otro sitio
 *                              podría dejar a quien lo usa con una sesión que no
 *                              abrió).
 *   4. ¿Método raro?           405: el panel solo usa GET, HEAD y POST.
 *   5. ¿Ruta pública?          pasa (solo /entrar).
 *   6. ¿Sesión válida?         si no, 303 a entrar.
 */
export async function pasarPuerta(peticion: Request, url: URL, locals: unknown): Promise<Response | null> {
  if (!esRutaDelPanel(url.pathname)) return null;

  if (!secreto(locals, SECRETO)) return faltaElSecreto();

  if (peticion.method === 'POST' && !origenValido(peticion, url)) {
    console.warn(`[panel] POST rechazado por Origin ajeno en ${url.pathname}.`);
    return respuestaOrigenAjeno();
  }

  if (!['GET', 'HEAD', 'POST'].includes(peticion.method)) {
    return new Response('Método no permitido.\n', {
      status: 405,
      headers: cabecerasPanel({ 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD, POST' }),
    });
  }

  const p = prefijoPanel();
  if (SIN_SESION.some((s) => sinBarra(url.pathname) === `${p}${s}`)) return null;

  /* `baseDeDatos` lanza si no hay binding, y eso NO puede abrir el panel. */
  try {
    const db = baseDeDatos(locals);
    const sesion = await sesionValida(db, idDeLaPeticion(peticion));
    if (sesion) {
      const cookie = await renovarSiHaceFalta(db, sesion);
      const l = locals as { panel?: ContextoPanel; cookieRenovada?: string };
      l.panel = { sesion };
      if (cookie) l.cookieRenovada = cookie;
      return null;
    }
  } catch (fallo) {
    console.error('[panel] la puerta no pudo comprobar la sesión:', mensaje(fallo));
  }
  return aEntrar(url);
}

/**
 * A dónde ir tras entrar, validado contra REDIRECCIÓN ABIERTA: tiene que ser
 * del panel y no empezar por `//` (que sería otro sitio disfrazado de ruta).
 */
export function destinoSeguro(crudo: string | null): string {
  const p = prefijoPanel();
  if (!crudo || crudo.startsWith('//') || crudo.includes('\\')) return p;
  const camino = crudo.split(/[?#]/)[0]!;
  if (!esRutaDelPanel(camino)) return p;
  if (sinBarra(camino) === `${p}/entrar`) return p;
  return crudo;
}
