/**
 * sesion.ts — crear, comprobar y destruir la sesión del panel.
 *
 * La cookie se llama `panel_sesion` y su `Path` es el prefijo del panel.
 *
 * POR QUE LA SESION VIVE EN D1 Y NO EN LA COOKIE
 * ===========================================================================
 * Un token firmado no necesita base, pero no se puede invalidar: mientras no
 * caduque, vale. Con la sesión en una tabla, salir es un `DELETE` y la cookie
 * vieja deja de servir en ese instante. Esa es la diferencia entre «cerrar
 * sesión» y «olvidar la cookie». El coste es una consulta por petición AL
 * PANEL, por clave primaria; el sitio público no toca esta tabla.
 *
 * LA COOKIE, CAMPO POR CAMPO
 * ---------------------------------------------------------------------------
 *   HttpOnly          JavaScript no la puede leer: un XSS no se la lleva.
 *   Secure            solo por HTTPS (localhost cuenta como seguro).
 *   SameSite=Strict   el navegador NO la manda en peticiones que vienen de otro
 *                     sitio. Es la defensa principal contra CSRF.
 *   Path=<prefijo>    no viaja al sitio público, así que la caché de las
 *                     páginas públicas no ve nunca una petición con cookie.
 *   Max-Age           30 días, renovados al usarla.
 *
 * `Secure` no se desactiva nunca, ni en local: una bandera de seguridad que se
 * apaga según el entorno es una bandera que algún día se queda apagada.
 */

import type { BaseEscritura } from './entorno';
import { mensaje } from './entorno';
import { prefijoPanel } from './ruta';

export const COOKIE = 'panel_sesion';

export const DIAS_SESION = 30;
const SEGUNDOS_SESION = DIAS_SESION * 24 * 60 * 60;

/** Renovar «al usarla» no puede ser un UPDATE por clic: solo si queda menos de un día. */
const RENOVAR_SI_QUEDA_MENOS_DE = 24 * 60 * 60;

export interface Sesion {
  id: string;
  expira: Date;
}

/** 256 bits de `crypto.getRandomValues`, en hex: no se adivinan ni se recorren. */
function nuevoId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Se comprueba la forma ANTES de ir a la base: una cookie basura no merece consulta. */
const FORMA_ID = /^[0-9a-f]{64}$/;

export function cabeceraCookie(id: string): string {
  return `${COOKIE}=${id}; HttpOnly; Secure; SameSite=Strict; Path=${prefijoPanel()}; Max-Age=${SEGUNDOS_SESION}`;
}

/**
 * La cookie que BORRA la sesión del navegador: mismo `Path` y mismas banderas.
 * Con otro `Path` el navegador guardaría una segunda cookie vacía y conservaría
 * la buena («cerré sesión y sigo dentro»).
 */
export function cabeceraCookieVacia(): string {
  return `${COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=${prefijoPanel()}; Max-Age=0`;
}

/** El id de sesión que trae la petición, o `null`. */
export function idDeLaPeticion(peticion: Request): string | null {
  const crudo = peticion.headers.get('Cookie');
  if (!crudo) return null;
  for (const trozo of crudo.split(';')) {
    const igual = trozo.indexOf('=');
    if (igual < 0) continue;
    if (trozo.slice(0, igual).trim() !== COOKIE) continue;
    const valor = trozo.slice(igual + 1).trim();
    return FORMA_ID.test(valor) ? valor : null;
  }
  return null;
}

const enISO = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');

/**
 * Abre una sesión. `ip` y `ua` se guardan para poder responder «¿desde dónde
 * se entró?», no para autorizar: atar la sesión a la IP echaría a quien lo usa
 * cada vez que su celular cambie de red.
 */
export async function abrirSesion(db: BaseEscritura, ip: string, ua: string): Promise<{ id: string; cookie: string }> {
  const id = nuevoId();
  const expira = new Date(Date.now() + SEGUNDOS_SESION * 1000);
  await db
    .prepare('INSERT INTO sesiones (id, expires_at, ultima_ip, ultima_ua) VALUES (?1, ?2, ?3, ?4)')
    .bind(id, enISO(expira), ip.slice(0, 64), ua.slice(0, 256))
    .run();

  /* La entrada es la única escritura frecuente de la tabla: aquí se barre lo
     caducado. Un fallo de la limpieza no puede impedir entrar. */
  try {
    await db.prepare("DELETE FROM sesiones WHERE expires_at < datetime('now')").run();
  } catch {
    /* accesoria */
  }
  return { id, cookie: cabeceraCookie(id) };
}

/**
 * ¿Hay sesión válida? `null` si no. La caducidad la decide la base en el
 * `WHERE`, con su propio reloj, y no JavaScript después de leer.
 *
 * NO lanza: si D1 falla devuelve `null` y la puerta manda a entrar. Un fallo
 * de la base no puede abrir el panel.
 */
export async function sesionValida(db: BaseEscritura, id: string | null): Promise<Sesion | null> {
  if (!id || !FORMA_ID.test(id)) return null;
  try {
    const fila = await db
      .prepare("SELECT id, expires_at FROM sesiones WHERE id = ?1 AND expires_at > datetime('now')")
      .bind(id)
      .first<{ id: string; expires_at: string }>();
    if (!fila) return null;
    return { id: fila.id, expira: new Date(`${fila.expires_at.replace(' ', 'T')}Z`) };
  } catch (fallo) {
    console.error('[panel] no se pudo comprobar la sesión:', mensaje(fallo));
    return null;
  }
}

/** Renueva la caducidad si ya queda poco. Devuelve la cookie nueva o `null`. Nunca lanza. */
export async function renovarSiHaceFalta(db: BaseEscritura, sesion: Sesion): Promise<string | null> {
  const quedan = (sesion.expira.getTime() - Date.now()) / 1000;
  if (quedan > RENOVAR_SI_QUEDA_MENOS_DE) return null;
  const expira = new Date(Date.now() + SEGUNDOS_SESION * 1000);
  try {
    await db
      .prepare("UPDATE sesiones SET expires_at = ?2 WHERE id = ?1 AND expires_at > datetime('now')")
      .bind(sesion.id, enISO(expira))
      .run();
    return cabeceraCookie(sesion.id);
  } catch {
    return null;
  }
}

/**
 * Cierra la sesión BORRANDO la fila: una fila que no existe no se puede
 * revalidar por error, y no hay un estado «cerrada pero presente» que una
 * consulta futura pudiera olvidar filtrar.
 */
export async function cerrarSesion(db: BaseEscritura, id: string | null): Promise<void> {
  if (!id || !FORMA_ID.test(id)) return;
  try {
    await db.prepare('DELETE FROM sesiones WHERE id = ?1').bind(id).run();
  } catch (fallo) {
    console.error('[panel] no se pudo borrar la sesión:', mensaje(fallo));
  }
}
