/**
 * correr.mjs — `npm test`: todas las pruebas que no necesitan el Worker
 * corriendo, una detrás de otra, y la parte estructural de la puerta.
 *
 * La prueba de punta a punta contra el Worker construido es aparte:
 * `npm run build && npm run test:e2e`.
 */

import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

const PASOS = [
  ['pruebas/probar-saneador.mjs'],
  ['pruebas/probar-saneador-markdown.mjs'],
  ['pruebas/probar-puerta.mjs'],
  ['pruebas/probar-cerrojo.mjs'],
  ['pruebas/probar-clave-cli.mjs'],
  ['pruebas/probar-prospectos.mjs'],
  ['pruebas/probar-cargar-prospectos.mjs'],
  ['bin/panel.mjs', 'verificar-puerta', '--codigo'],
];

let pasadas = 0;
let total = 0;
const fallidos = [];
for (const [archivo, ...args] of PASOS) {
  const r = spawnSync(process.execPath, [join(RAIZ, archivo), ...args], { cwd: RAIZ, encoding: 'utf8' });
  const salida = `${r.stdout}${r.stderr}`;
  process.stdout.write(salida);
  /* «N/M pruebas pasan» de cada fichero; verificar-puerta cuenta sus OK/FALLA. */
  const m = /(\d+)\/(\d+) pruebas pasan/.exec(salida);
  if (m) {
    pasadas += Number(m[1]);
    total += Number(m[2]);
  } else {
    const ok = (salida.match(/^OK /gm) ?? []).length;
    const mal = (salida.match(/^FALLA/gm) ?? []).length;
    pasadas += ok;
    total += ok + mal;
  }
  if (r.status !== 0) fallidos.push(archivo);
}

console.log(`\n==================================================`);
console.log(`${pasadas}/${total} comprobaciones pasan en ${PASOS.length} ficheros.`);
if (fallidos.length) {
  console.log(`FALLAN: ${fallidos.join(', ')}`);
  process.exit(1);
}
