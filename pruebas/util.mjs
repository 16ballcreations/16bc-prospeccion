/**
 * util.mjs — lo compartido por las pruebas.
 *
 *   cargar(rel)   compila de verdad un fichero de src/ con esbuild (en memoria)
 *                 y lo importa. El módulo virtual de la integración se
 *                 sustituye por una configuración de prueba, la misma forma
 *                 que produce `leerOpciones`.
 *   baseDePrueba  un D1 de mentira sobre `node:sqlite` con las migraciones de
 *                 migrations/ aplicadas: prepare/bind/first/all/run/batch, con
 *                 batch en transacción (como D1). Así las pruebas corren el
 *                 SQL real, incluido `changes()` y los NOT NULL del cerrojo.
 *   caso / resumir  el recuento de siempre, sin marco de pruebas.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { leerOpciones } from '../integracion/config.mjs';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

export const CONFIG = leerOpciones({
  marca: { nombre: 'Panel de prueba', acento: '#e63946', soporte: '570000000000', dominio: 'ejemplo.co', logo: '/logo.svg' },
  panel: { saludo: 'Ana María' },
});

/**
 * El `env` de `cloudflare:workers` en las pruebas: un objeto global que cada
 * prueba llena con `usarEnv({ DB, ADMIN_CLAVE_HASH })`.
 */
globalThis.__envPanel ??= {};
export function usarEnv(valores) {
  for (const k of Object.keys(globalThis.__envPanel)) delete globalThis.__envPanel[k];
  Object.assign(globalThis.__envPanel, valores);
}

const virtuales = (config) => ({
  name: 'virtuales-panel',
  setup(b) {
    b.onResolve({ filter: /^(virtual:panel\/|cloudflare:workers$|astro:middleware$)/ }, (a) => ({ path: a.path, namespace: 'vpanel' }));
    b.onLoad({ filter: /.*/, namespace: 'vpanel' }, (a) => {
      if (a.path === 'cloudflare:workers') return { contents: 'export const env = globalThis.__envPanel;', loader: 'js' };
      if (a.path === 'astro:middleware') return { contents: 'export const defineMiddleware = (f) => f;', loader: 'js' };
      return { contents: `export default ${JSON.stringify(config)};`, loader: 'js' };
    });
  },
});

/** Importa un fichero TS de src/ compilado de verdad. */
export async function cargar(rel, config = CONFIG) {
  const { outputFiles } = await build({
    entryPoints: [join(RAIZ, rel)],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    plugins: [virtuales(config)],
    define: { 'import.meta.env': '{"BASE_URL":"/"}' },
    logLevel: 'error',
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
}

/* ------------------------------------------------------------ D1 de prueba */

let DatabaseSync;
async function sqlite() {
  if (!DatabaseSync) {
    /* node:sqlite avisa de que es experimental en algunas versiones: el aviso
       no es un fallo de la prueba. */
    const avisar = process.emitWarning;
    process.emitWarning = (w, ...r) => (String(w).includes('SQLite') ? undefined : avisar.call(process, w, ...r));
    ({ DatabaseSync } = await import('node:sqlite'));
  }
  return DatabaseSync;
}

/** Las migraciones de migrations/, en orden, como texto. */
export function migraciones() {
  const dir = join(RAIZ, 'migrations');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => ({ nombre: f, sql: readFileSync(join(dir, f), 'utf8') }));
}

export async function baseDePrueba() {
  const Db = await sqlite();
  const db = new Db(':memory:');
  /* D1 tiene las claves foráneas encendidas; SQLite a secas, no. */
  db.exec('PRAGMA foreign_keys = ON');
  for (const m of migraciones()) db.exec(m.sql);

  const sentencia = (sql, valores = []) => ({
    _sql: sql,
    _valores: valores,
    bind: (...v) => sentencia(sql, v),
    async first() {
      return db.prepare(sql).get(...valores) ?? null;
    },
    async all() {
      return { results: db.prepare(sql).all(...valores) };
    },
    async run() {
      const r = db.prepare(sql).run(...valores);
      return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    },
  });

  return {
    sqlite: db,
    prepare: (sql) => sentencia(sql),
    async batch(lista) {
      db.exec('BEGIN');
      try {
        const res = [];
        /* Como D1: un SELECT dentro del batch devuelve sus filas en `results`. */
        for (const s of lista) {
          if (/^\s*(SELECT|WITH)/i.test(s._sql)) res.push({ results: (await s.all()).results, meta: { changes: 0 } });
          else res.push(await s.run());
        }
        db.exec('COMMIT');
        return res;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

/* ------------------------------------------------------------- recuento */

export const cuenta = { fallos: 0, pasadas: 0 };

export function caso(nombre, ok, detalle = '') {
  if (ok) cuenta.pasadas++;
  else cuenta.fallos++;
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}`);
  if (!ok && detalle) console.log(`        ${detalle}`);
}

export function resumir(que) {
  const total = cuenta.pasadas + cuenta.fallos;
  console.log(`\n${cuenta.pasadas}/${total} pruebas pasan (${que}).`);
  if (cuenta.fallos) console.log(`${cuenta.fallos} FALLO(S).`);
  process.exit(cuenta.fallos ? 1 : 0);
}

export { pathToFileURL };
