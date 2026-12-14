/**
 * POST <prefijo>/salir — cerrar sesión de verdad.
 *
 *   1. BORRAR LA FILA de `sesiones`: desde aquí la cookie vieja no vale aunque
 *      alguien la haya copiado.
 *   2. VACIAR LA COOKIE del navegador.
 *
 * Primero la base: si se vaciara la cookie y fallara el borrado, la sesión
 * seguiría viva con un id que quien usa el panel ya no tiene pero que sigue valiendo.
 *
 * Solo POST (pasa por `Origin`) y con sesión (no está en SIN_SESION).
 */
import type { APIRoute } from 'astro';
import { baseDeDatos, mensaje } from '../../nucleo/entorno';
import { idDeLaPeticion, cerrarSesion, cabeceraCookieVacia } from '../../nucleo/sesion';
import { cabecerasPanel } from '../../nucleo/puerta';
import { rutaPanel } from '../../nucleo/ruta';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    await cerrarSesion(baseDeDatos(locals), idDeLaPeticion(request));
  } catch (fallo) {
    console.error('[panel] salir sin base:', mensaje(fallo));
  }
  return new Response(null, {
    status: 303,
    headers: cabecerasPanel({ Location: rutaPanel('/entrar'), 'Set-Cookie': cabeceraCookieVacia() }),
  });
};

/** Un GET no cierra nada: lleva al panel. Así la ruta existe y dice que solo responde a POST. */
export const GET: APIRoute = () =>
  new Response(null, { status: 303, headers: cabecerasPanel({ Location: rutaPanel() }) });
