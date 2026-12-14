/**
 * hash-clave — genera el hash de la clave del panel (`ADMIN_CLAVE_HASH`).
 *
 * El Worker solo verifica; esto se corre a mano en el computador de quien
 * instala el panel (`npm run hash-clave`).
 *
 * SIN ARGUMENTO GENERA LA CLAVE, Y ES LO RECOMENDADO: 24 caracteres al azar
 * (~140 bits) hacen del límite de intentos una formalidad. Se guarda
 * en el gestor de claves del teléfono; no tiene que memorizarla.
 *
 * La clave se imprime UNA vez y no se guarda en ningún sitio.
 */

import { webcrypto as crypto } from 'node:crypto';

/* 100.000 y no más: Cloudflare Workers rechaza PBKDF2 por encima de ese número
   y el panel (src/nucleo/clave.ts) no acepta hashes con más. */
const ITERACIONES = 100_000;

/* Sin caracteres que se confundan al leerlos o teclearlos en un móvil. */
const ALFABETO = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789-_';

const b64 = (bytes) => Buffer.from(bytes).toString('base64');

export function claveAlAzar(largo = 24) {
  const bytes = crypto.getRandomValues(new Uint8Array(largo));
  return [...bytes].map((b) => ALFABETO[b % ALFABETO.length]).join('');
}

export async function hashear(clave) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: sal, iterations: ITERACIONES, hash: 'SHA-256' }, material, 256);
  return `pbkdf2$sha256$${ITERACIONES}$${b64(sal)}$${b64(new Uint8Array(bits))}`;
}

/** La misma comprobación que el panel (src/nucleo/clave.ts, `esLaClave`). */
export async function comprobarHash(clave, guardado) {
  const p = String(guardado).split('$');
  if (p.length !== 5 || p[0] !== 'pbkdf2' || p[1] !== 'sha256') return false;
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: Buffer.from(p[3], 'base64'), iterations: Number(p[2]), hash: 'SHA-256' },
    material,
    256,
  );
  return Buffer.from(new Uint8Array(bits)).equals(Buffer.from(p[4], 'base64'));
}

export async function hashClave(o) {
  const dada = o._[0];
  const clave = dada ?? claveAlAzar();
  const hash = await hashear(clave);
  console.log('');
  if (!dada) {
    console.log('CLAVE (se muestra UNA vez: guárdala en el gestor de claves)');
    console.log('------------------------------------------------------------');
    /* Sin sangría: lo que se copia de la línea es la clave exacta. */
    console.log(`${clave}\n`);
  }
  console.log('HASH (esto es lo que se declara como secreto; no es la clave)');
  console.log('------------------------------------------------------------');
  /* SIN espacios delante: wrangler solo quita los del final, y un hash pegado
     con espacios delante hace que el panel rechace la clave buena. */
  console.log(`${hash}\n`);
  console.log('EN EL WORKER (recomendado: sin copiar ni pegar)');
  console.log('  npm run poner-clave -- <worker>              (pide la clave oculta y se la da a wrangler)\n');
  console.log('A MANO');
  console.log('  npx wrangler secret put ADMIN_CLAVE_HASH     (y pega el hash, sin espacios)\n');
  /* Entre comillas simples DENTRO del fichero: wrangler expande los `$` de
     .dev.vars y, sin ellas, `$sha256$100000$...` llega mutilado y el panel
     rechaza la clave buena. */
  console.log('EN LOCAL (.dev.vars, que NO se versiona; el hash entre comillas simples)');
  console.log(`  ADMIN_CLAVE_HASH='${hash}'\n`);
  return 0;
}
