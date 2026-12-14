/**
 * probar-clave-cli.mjs — `hash-clave` y `poner-clave`.
 *
 * Lo que se cuida: en Windows, un hash con espacios delante, PowerShell 5.1
 * comiéndose las comillas dobles de la clave o una tubería poniéndole un BOM
 * al hash hacen que el panel rechace la clave buena.
 *
 * Aquí, un proyecto falso con un wrangler falso que guarda en un fichero los
 * argumentos y lo que le llega por la entrada estándar.
 *
 * Uso: node pruebas/probar-clave-cli.mjs
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cargar, caso, resumir, RAIZ } from './util.mjs';

const C = await cargar('src/nucleo/clave.ts');
const CLI = join(RAIZ, 'bin', 'panel.mjs');

const raiz = mkdtempSync(join(tmpdir(), 'panel clave '));
const sitio = join(raiz, 'sitio con espacios');
const dirW = join(sitio, 'node_modules', 'wrangler');
mkdirSync(join(dirW, 'bin'), { recursive: true });
writeFileSync(join(sitio, 'package.json'), '{"name":"sitio","private":true}');
writeFileSync(join(dirW, 'package.json'), JSON.stringify({ name: 'wrangler', bin: { wrangler: './bin/wrangler.js' }, exports: { './package.json': './package.json' } }));
writeFileSync(
  join(dirW, 'bin', 'wrangler.js'),
  `const fs = require('node:fs');
let entrada = '';
process.stdin.on('data', (d) => (entrada += d)).on('end', () => {
  fs.writeFileSync('recibido.json', JSON.stringify({ args: process.argv.slice(2), entrada }));
});
`,
);
const recibido = join(sitio, 'recibido.json');
const correr = (args, input) => {
  rmSync(recibido, { force: true });
  return spawnSync(process.execPath, [CLI, ...args], { cwd: sitio, input, encoding: 'utf8' });
};
const leido = () => (existsSync(recibido) ? JSON.parse(readFileSync(recibido, 'utf8')) : null);

try {
  console.log('\n=== 1. HASH-CLAVE ===\n');
  const h = spawnSync(process.execPath, [CLI, 'hash-clave', 'una-clave-de-prueba'], { encoding: 'utf8' });
  const lineaHash = h.stdout.split(/\r?\n/).find((l) => l.includes('pbkdf2$') && !l.includes('ADMIN_CLAVE_HASH'));
  caso('el hash sale SIN espacios delante (se copia la línea entera)', /^pbkdf2\$sha256\$100000\$/.test(lineaHash ?? ''), JSON.stringify(lineaHash));
  caso('…y el panel lo acepta', await C.esLaClave('una-clave-de-prueba', lineaHash));
  caso('la salida recomienda poner-clave', h.stdout.includes('npm run poner-clave'));
  const g = spawnSync(process.execPath, [CLI, 'hash-clave'], { encoding: 'utf8' });
  const lineas = g.stdout.split(/\r?\n/);
  const clave = lineas[lineas.findIndex((l) => l.startsWith('CLAVE')) + 2];
  const hash = lineas.find((l) => l.startsWith('pbkdf2$'));
  caso('la clave generada también sale sin sangría y verifica', /^[A-Za-z0-9_-]{24}$/.test(clave ?? '') && (await C.esLaClave(clave, hash)));

  console.log('\n=== 2. EL PANEL SE DEFIENDE DE LO PEGADO ===\n');
  caso('hash con dos espacios delante: se acepta', await C.esLaClave('una-clave-de-prueba', `  ${lineaHash}`));
  caso('hash con BOM delante (tubería de PowerShell): se acepta', await C.esLaClave('una-clave-de-prueba', `﻿${lineaHash}`));
  caso('…pero la clave mala sigue fuera', !(await C.esLaClave('otra-clave-cualquiera', `  ${lineaHash}`)));

  console.log('\n=== 3. PONER-CLAVE ===\n');
  const conComillas = 'con"comillas" y espacios $x 1234';
  let r = correr(['poner-clave', 'tienda-dev'], `${conComillas}\n`);
  let w = leido();
  caso('termina bien', r.status === 0, r.stderr);
  caso('wrangler recibe secret put ADMIN_CLAVE_HASH --name tienda-dev', JSON.stringify(w?.args) === '["secret","put","ADMIN_CLAVE_HASH","--name","tienda-dev"]', JSON.stringify(w?.args));
  caso('el hash va por la entrada estándar, sin espacios, saltos ni BOM', /^pbkdf2\$sha256\$100000\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/.test(w?.entrada ?? ''), JSON.stringify(w?.entrada));
  caso('una clave con comillas dobles y espacios llega ENTERA (el panel la acepta)', await C.esLaClave(conComillas, w?.entrada));
  caso('la clave no aparece en la salida', !r.stdout.includes(conComillas) && !r.stderr.includes(conComillas));
  r = correr(['poner-clave', 'tienda-dev'], `﻿${conComillas}\r\n`);
  caso('si la clave llega con BOM (tubería de PowerShell), se quita', r.status === 0 && (await C.esLaClave(conComillas, leido()?.entrada)));
  r = correr(['poner-clave', 'prospeccion'], 'una-clave-suficiente\n');
  caso('un Worker de producción sin --produccion: no llama a wrangler', r.status === 1 && !leido() && r.stderr.includes('--produccion'));
  r = correr(['poner-clave', 'prospeccion', '--produccion'], 'una-clave-suficiente\n');
  caso('…con --produccion, sí', r.status === 0 && leido()?.args.at(-1) === 'prospeccion');
  r = correr(['poner-clave', 'tienda-dev'], 'corta\n');
  caso('clave de menos de 12: no se cambia nada', r.status === 1 && !leido());
  r = correr(['poner-clave'], '');
  caso('sin Worker: error que dice cómo', r.status === 1 && r.stderr.includes('Falta el nombre del Worker'));
  r = correr(['poner-clave', 'tienda-dev', '--generar'], '');
  const gen = r.stdout.split(/\r?\n/);
  const claveGen = gen[gen.findIndex((l) => l.startsWith('CLAVE')) + 1];
  caso('--generar: la enseña una vez y el hash enviado es de ella', r.status === 0 && /^[A-Za-z0-9_-]{24}$/.test(claveGen ?? '') && (await C.esLaClave(claveGen, leido()?.entrada)));
  const sinWrangler = spawnSync(process.execPath, [CLI, 'poner-clave', 'tienda-dev'], { cwd: raiz, input: 'una-clave-suficiente\n', encoding: 'utf8' });
  caso('fuera del proyecto (sin wrangler): error claro', sinWrangler.status === 1 && sinWrangler.stderr.includes('npm install'));
} finally {
  rmSync(raiz, { recursive: true, force: true });
}

resumir('clave por la línea de comandos');
