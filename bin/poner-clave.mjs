/**
 * poner-clave — pone la clave del panel en un Worker SIN copiar ni pegar el hash.
 *
 *   npm run poner-clave -- <worker> [--produccion] [--generar]
 *
 * POR QUÉ. Con `hash-clave` + `wrangler secret put`, en Windows el panel
 * puede rechazar la clave buena:
 *   1. el hash salía con dos espacios delante y wrangler solo quita los del final;
 *   2. PowerShell 5.1 borra las comillas dobles de un argumento (`con"comilla`
 *      llega como `concomilla`): el hash era de OTRA clave;
 *   3. pasado por una tubería de PowerShell, el hash lleva un BOM invisible delante.
 *
 * Este comando pide la clave OCULTA (no va como argumento, así que ninguna
 * terminal la toca ni queda en el historial), calcula el hash con el formato
 * del panel, lo comprueba en local y se lo da a wrangler por la entrada
 * estándar, sin espacios ni BOM. La clave no se imprime ni se guarda.
 *
 * Con `--generar` no la pide: genera una de 24 caracteres y la enseña UNA vez.
 * Un Worker cuyo nombre no acaba en -dev o -pruebas solo se acepta con
 * `--produccion`. Se corre desde la raíz del proyecto (usa su wrangler).
 */

import { spawnSync } from 'node:child_process';
import { claveAlAzar, comprobarHash, hashear } from './hash-clave.mjs';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/** El bin de wrangler instalado en el proyecto: se lanza con este Node y sin shell. */
export function binDeWrangler(dir = process.cwd()) {
  const requerir = createRequire(join(dir, 'package.json'));
  let paquete;
  try {
    paquete = requerir.resolve('wrangler/package.json');
  } catch {
    throw new Error(`No encuentro wrangler en ${dir}: corre npm install.`);
  }
  const { bin } = JSON.parse(readFileSync(paquete, 'utf8'));
  const relativo = typeof bin === 'string' ? bin : bin?.wrangler;
  if (!relativo) throw new Error(`wrangler/package.json (${paquete}) no declara su bin.`);
  return join(dirname(paquete), relativo);
}

export const MINIMO = 12;

/** Lee una línea sin enseñarla. Sin terminal (pruebas, tubería), la primera línea de la entrada. */
export function pedirOculta(texto, entrada = process.stdin, salida = process.stdout) {
  return new Promise((ok, mal) => {
    if (!entrada.isTTY) {
      let s = '';
      entrada.setEncoding('utf8');
      entrada.on('data', (d) => (s += d)).on('end', () => ok(s.replace(/^﻿/, '').split(/\r?\n/)[0] ?? ''));
      return;
    }
    salida.write(texto);
    let s = '';
    entrada.setRawMode(true);
    entrada.resume();
    entrada.setEncoding('utf8');
    const al = (d) => {
      for (const c of d) {
        if (c === '\r' || c === '\n') {
          entrada.setRawMode(false);
          entrada.pause();
          entrada.off('data', al);
          salida.write('\n');
          return ok(s);
        }
        if (c === '\u0003') {
          entrada.setRawMode(false);
          entrada.off('data', al);
          salida.write('\n');
          return mal(new Error('Cancelado. No se cambió nada.'));
        }
        if (c === '\u007f' || c === '\b') {
          if (s.length) {
            s = s.slice(0, -1);
            salida.write('\b \b');
          }
          continue;
        }
        s += c;
        salida.write('*');
      }
    };
    entrada.on('data', al);
  });
}

/** Los argumentos de wrangler: el hash NO va aquí, va por la entrada estándar. */
export const argumentosSecreto = (worker) => ['secret', 'put', 'ADMIN_CLAVE_HASH', '--name', worker];

export async function ponerClave(o) {
  const worker = o._[0];
  if (!worker || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(worker)) {
    throw new Error('Falta el nombre del Worker (el `name` de wrangler.jsonc). Ej.: npm run poner-clave -- prospeccion --produccion');
  }
  if (!/-(dev|pruebas)$/.test(worker) && !o.produccion) {
    throw new Error(`«${worker}» no parece de pruebas. Para producción agrega --produccion.`);
  }
  const bin = binDeWrangler(process.cwd());

  let clave;
  if (o.generar) {
    clave = claveAlAzar();
  } else {
    clave = await pedirOculta('Clave del panel (no se ve al escribir): ');
    if (process.stdin.isTTY) {
      const otra = await pedirOculta('Repítela: ');
      if (otra !== clave) throw new Error('No coinciden. No se cambió nada.');
    }
  }
  if (clave.length < MINIMO) throw new Error(`La clave necesita al menos ${MINIMO} caracteres. No se cambió nada.`);

  const hash = await hashear(clave);
  if (!(await comprobarHash(clave, hash))) throw new Error('El hash no verifica en local. No se cambió nada.');

  console.log(`Poniendo ADMIN_CLAVE_HASH en ${worker}…`);
  const r = spawnSync(process.execPath, [bin, ...argumentosSecreto(worker)], {
    input: hash,
    stdio: ['pipe', 'inherit', 'inherit'],
    windowsHide: true,
  });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error('wrangler falló; la clave NO cambió.');
  if (o.generar) {
    console.log('\nCLAVE (se muestra UNA vez: guárdala en el gestor de claves)');
    console.log(clave);
  }
  console.log('\nListo. Ya se puede entrar al panel con esa clave.');
  return 0;
}
