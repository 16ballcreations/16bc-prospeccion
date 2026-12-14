/**
 * verificar-puerta — demuestra que no se puede llegar al panel sin pasar por
 * la puerta. Dos partes:
 *
 *   --codigo  (dentro de `npm test`)
 *     1. El middleware de la puerta llama a `pasarPuerta` ANTES de `next()` y
 *        devuelve su corte tal cual.
 *     2. La integración registra la puerta con `order: 'pre'` y TODA ruta con
 *        `prerender: false`.
 *     3. Todo fichero de ruta declara `prerender = false`, existe y está
 *        registrado en integracion/rutas.mjs.
 *     4. La puerta solo deja sin sesión `/entrar`.
 *
 *   por defecto (después de `astro build`; `npm run build` lo corre solo)
 *     5. No hay NINGÚN HTML del panel en dist/ (si se colara uno, el borde lo
 *        serviría sin ejecutar el Worker). Es la prueba de verdad.
 *     6. `run_worker_first` y `_routes.json`, si existen, no excluyen el panel.
 *     7. Ningún sitemap de dist/ menciona el panel.
 *
 * Sale con código 1 si algo falla: enganchado al build, un panel abierto no
 * se publica.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

export async function verificarPuerta(o) {
  let fallos = 0;
  const comprobar = (nombre, ok, detalle = '') => {
    console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}`);
    if (!ok) {
      fallos++;
      if (detalle) console.log(`        ${detalle}`);
    }
  };

  if (o.codigo) comprobarCodigo(comprobar);
  else comprobarDist(comprobar, join(process.cwd(), typeof o.dist === 'string' ? o.dist : 'dist'), typeof o.prefijo === 'string' ? o.prefijo : '/admin');

  console.log('');
  if (fallos) {
    console.log(`${fallos} FALLO(S). La puerta del panel NO está garantizada.`);
    return 1;
  }
  console.log('La puerta del panel está garantizada.');
  return 0;
}

function comprobarCodigo(comprobar) {
  const leer = (rel) => readFileSync(join(RAIZ, rel), 'utf8');

  /* 1 */
  const mw = leer('src/middleware/puerta.ts');
  const posPuerta = mw.indexOf('pasarPuerta(');
  const posNext = mw.indexOf('await next()');
  comprobar('el middleware de la puerta importa pasarPuerta', /from '\.\.\/nucleo\/puerta'/.test(mw));
  comprobar('llama a la puerta ANTES de next()', posPuerta > 0 && posNext > 0 && posPuerta < posNext);
  comprobar('devuelve el corte de la puerta tal cual', /if\s*\(\s*corte\s*\)\s*return\s+corte/.test(mw));

  /* 2 */
  const integ = leer('integracion/index.mjs');
  comprobar('la integración registra la puerta con order: pre', integ.includes("src/middleware/puerta.ts'), order: 'pre'"));
  const inyecciones = integ.match(/injectRoute\(\{.*\}\);/g) ?? [];
  comprobar('hay rutas inyectadas', inyecciones.length > 0);
  comprobar(
    'toda ruta inyectada lleva prerender: false',
    inyecciones.every((i) => /prerender:\s*false/.test(i)),
    inyecciones.filter((i) => !/prerender:\s*false/.test(i)).join(' | '),
  );

  /* 3 */
  const rutas = leer('integracion/rutas.mjs');
  const declaradas = [...rutas.matchAll(/\[\s*'[^']*',\s*'(src\/rutas\/[^']+)'\s*\]/g)].map((m) => m[1]);
  comprobar('hay rutas declaradas (integracion/rutas.mjs)', declaradas.length > 0);
  for (const rel of declaradas) {
    const existe = existsSync(join(RAIZ, rel));
    comprobar(`${rel} existe`, existe);
    if (existe) {
      comprobar(`${rel} declara prerender = false`, /export\s+const\s+prerender\s*=\s*false/.test(leer(rel)));
    }
  }
  const enDisco = [];
  const recorrer = (d) => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) recorrer(p);
      else if (/\.(astro|ts)$/.test(e)) enDisco.push(relative(RAIZ, p).replace(/\\/g, '/'));
    }
  };
  recorrer(join(RAIZ, 'src/rutas'));
  const sueltas = enDisco.filter((r) => !declaradas.includes(r));
  comprobar('no hay ficheros de ruta sin registrar', sueltas.length === 0, sueltas.join(', '));
  const paginas = existsSync(join(RAIZ, 'src/pages/admin'));
  comprobar('no hay páginas propias en src/pages/admin', !paginas, 'Las páginas del panel van en src/rutas/ y en integracion/rutas.mjs.');

  /* 4 */
  const puerta = leer('src/nucleo/puerta.ts');
  const sinSesion = /const SIN_SESION = \[([^\]]*)\]/.exec(puerta)?.[1]?.trim();
  comprobar("solo '/entrar' no exige sesión", sinSesion === "'/entrar'", `SIN_SESION = [${sinSesion}]`);
}

function comprobarDist(comprobar, dist, prefijo) {
  if (!existsSync(dist)) {
    comprobar(`existe ${relative(process.cwd(), dist) || dist}`, false, 'Corre `astro build` antes.');
    return;
  }
  /* Astro 7 + adaptador 14: lo que el borde sirve como fichero está en
     dist/client y el Worker en dist/server. */
  const estaticos = existsSync(join(dist, 'client')) ? join(dist, 'client') : dist;
  const seg = prefijo.replace(/^\//, '');
  const colados = [];
  const sitemaps = [];
  const buscar = (d) => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) {
        /* Dentro del Worker está el código del panel, y debe estar. */
        if (d === dist && e === 'server') continue;
        buscar(p);
      } else {
        const rel = relative(estaticos, p).replace(/\\/g, '/');
        if (/\.html?$/.test(e) && (rel === `${seg}.html` || rel.startsWith(`${seg}/`))) colados.push(rel);
        if (/sitemap.*\.xml$/.test(e)) sitemaps.push(p);
      }
    }
  };
  buscar(estaticos);
  comprobar(`no hay ningún HTML de ${prefijo} entre los ficheros estáticos`, colados.length === 0, `Servibles sin Worker: ${colados.join(', ')}`);

  /* Si `run_worker_first` es una lista, el panel no puede estar excluido. Con
     `false` (lo normal) basta con que no haya ficheros del panel. */
  const wrangler = join(dist, 'server', 'wrangler.json');
  if (existsSync(wrangler)) {
    const primero = JSON.parse(readFileSync(wrangler, 'utf8')).assets?.run_worker_first;
    if (Array.isArray(primero)) {
      const excluido = primero.some((r) => r.startsWith('!') && (r === `!${prefijo}` || r.startsWith(`!${prefijo}/`)));
      comprobar('run_worker_first no excluye el panel', !excluido, JSON.stringify(primero));
    }
    comprobar('existe dist/server/wrangler.json', true);
  }

  const rutas = join(dist, '_routes.json');
  if (existsSync(rutas)) {
    const j = JSON.parse(readFileSync(rutas, 'utf8'));
    const excluido = (j.exclude ?? []).some((r) => r === prefijo || r.startsWith(`${prefijo}/`) || r.startsWith(`${prefijo}*`));
    comprobar('_routes.json no excluye el panel del Worker', !excluido, `exclude: ${JSON.stringify(j.exclude ?? [])}`);
  }
  for (const s of sitemaps) {
    const texto = readFileSync(s, 'utf8');
    comprobar(`${relative(dist, s)} no menciona ${prefijo}`, !texto.includes(`${prefijo}/`) && !texto.includes(`${prefijo}<`));
  }
}
