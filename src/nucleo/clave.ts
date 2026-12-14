/**
 * clave.ts — la clave del panel, guardada como HASH PBKDF2 y nunca en claro.
 *
 * Formato del secreto `ADMIN_CLAVE_HASH`:
 *
 *     pbkdf2$sha256$<iteraciones>$<sal en base64>$<hash en base64>
 *
 * Lleva el algoritmo y las iteraciones dentro: el día que se suba el coste,
 * los hashes viejos se siguen verificando con su propio número.
 *
 * 100.000 ITERACIONES COMO MÁXIMO
 * ---------------------------------------------------------------------------
 * Cloudflare Workers RECHAZA PBKDF2 por encima de 100.000 iteraciones. Node no
 * tiene ese límite, así que un hash de 210.000 (lo que pide OWASP) verifica en
 * local y falla SIEMPRE en producción, sin decir por qué. Por eso `esLaClave`
 * rechaza cualquier hash por encima del tope: mejor un «clave incorrecta» en
 * local que un panel que solo se rompe al publicarlo. Lo compensa que la clave
 * sea larga y al azar.
 */

/** Iteraciones de los hashes nuevos, y tope de los que se aceptan. */
export const ITERACIONES = 100_000;
const BITS = 256;
const SAL_BYTES = 16;

const b64 = (b: ArrayBuffer | Uint8Array): string => {
  const bytes = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = '';
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s);
};

const deB64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derivar(clave: string, sal: Uint8Array, iteraciones: number): Promise<Uint8Array> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: sal as unknown as BufferSource, iterations: iteraciones, hash: 'SHA-256' },
    material,
    BITS,
  );
  return new Uint8Array(bits);
}

/** Crea el hash de una clave. Lo usan las pruebas y el comando `hash-clave`; el Worker solo verifica. */
export async function hashearClave(clave: string, iteraciones = ITERACIONES): Promise<string> {
  const sal = crypto.getRandomValues(new Uint8Array(SAL_BYTES));
  const hash = await derivar(clave, sal, iteraciones);
  return `pbkdf2$sha256$${iteraciones}$${b64(sal)}$${b64(hash)}`;
}

/** Comparación en tiempo constante: gratis, y evita que alguien copie el atajo `===`. */
function igualesEnTiempoConstante(a: Uint8Array, b: Uint8Array): boolean {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/**
 * ¿Es ésta la clave del panel? FALLA CERRADO siempre: hash ausente, mal
 * escrito, con más iteraciones de las que admite Workers, o una derivación que
 * revienta → `false`. Nunca `true` por omisión.
 *
 * No hay identidad: es una clave compartida. Con una persona usando el panel
 * es aceptable, y queda escrito para que nadie lo descubra por sorpresa.
 */
export async function esLaClave(clave: string, guardado: string | undefined): Promise<boolean> {
  if (!guardado || !clave) return false;
  /* Defensa: un hash pegado con espacios delante (wrangler solo quita los del
     final) o con el BOM que pone una tubería de PowerShell rechazaría la clave
     buena. Ninguno puede ser
     parte de un hash válido, así que quitarlos no debilita nada. */
  const partes = guardado.replace(/^﻿/, '').trim().split('$');
  if (partes.length !== 5) return false;
  const [algo, hash, iterTexto, salB64, hashB64] = partes;
  if (algo !== 'pbkdf2' || hash !== 'sha256') return false;

  const iteraciones = Number(iterTexto);
  if (!Number.isInteger(iteraciones) || iteraciones < 1 || iteraciones > ITERACIONES) {
    console.error(
      `[panel] ADMIN_CLAVE_HASH tiene ${iterTexto} iteraciones; Workers admite como máximo ${ITERACIONES}. ` +
        'Genera otro con `npm run hash-clave`.',
    );
    return false;
  }

  try {
    const esperado = deB64(hashB64!);
    const obtenido = await derivar(clave, deB64(salB64!), iteraciones);
    return igualesEnTiempoConstante(obtenido, esperado);
  } catch {
    return false;
  }
}
