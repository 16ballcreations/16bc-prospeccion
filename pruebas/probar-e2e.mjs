/**
 * probar-e2e.mjs — el panel de punta a punta contra el Worker CONSTRUIDO
 * (`npm run build` antes), con una D1 local nueva en una carpeta temporal:
 *
 *   - aplica migrations/ y carga campanas/ejemplo.json en esa D1;
 *   - genera una clave de usar y tirar (no se imprime ni se guarda) y arranca
 *     `wrangler dev` con su hash;
 *   - /admin sin sesión manda a entrar, y todo /admin sale con noindex/no-store;
 *   - un POST con otro Origin (o sin Origin) se rechaza;
 *   - se entra con la clave y se recorre la prospección: lista, filtros, ficha
 *     con sus acciones (y el cerrojo), alta a mano, mapa, CSV y recursos;
 *   - salir invalida la cookie y el límite de intentos corta al décimo fallo.
 *
 * Al terminar para el Worker y borra la carpeta temporal. No toca
 * .wrangler/state ni ninguna cuenta de Cloudflare.
 *
 * Uso: npm run build && npm run test:e2e        (puerto: PUERTO_E2E, por defecto 8798)
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { claveAlAzar, hashear } from '../bin/hash-clave.mjs';
import { binDeWrangler } from '../bin/poner-clave.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUERTO = Number(process.env.PUERTO_E2E ?? 8798);
const BASE = `http://127.0.0.1:${PUERTO}`;
const ORIGEN = new URL(BASE).origin;

if (!existsSync(join(RAIZ, 'dist/server/wrangler.json'))) {
  console.error('Falta dist/server/wrangler.json: corre `npm run build` antes.');
  process.exit(1);
}

let fallos = 0;
let pasadas = 0;
const caso = (nombre, ok, detalle = '') => {
  ok ? pasadas++ : fallos++;
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}`);
  if (!ok && detalle) console.log(`        ${detalle}`);
};

/* ------------------------------------------------------------ preparar */

const WRANGLER = binDeWrangler(RAIZ);
const estado = mkdtempSync(join(tmpdir(), 'prospeccion-e2e-'));
const wrangler = (args) => {
  const r = spawnSync(process.execPath, [WRANGLER, ...args], { cwd: RAIZ, encoding: 'utf8', env: { ...process.env, CI: '1' }, windowsHide: true });
  if (r.status !== 0) throw new Error(`wrangler ${args.join(' ')} falló:\n${r.stderr || r.stdout}`);
};
const CLAVE = claveAlAzar();
let worker;

function pararWorker() {
  if (!worker || worker.exitCode !== null) return;
  /* En Windows, matar a wrangler deja vivo a workerd: se mata el árbol. */
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(worker.pid), '/T', '/F'], { stdio: 'ignore' });
  else worker.kill('SIGTERM');
}

async function arrancar() {
  console.log(`\nD1 local temporal: ${estado}`);
  wrangler(['d1', 'migrations', 'apply', 'prospeccion', '--local', '--persist-to', estado]);
  const sql = join(estado, 'ejemplo.sql');
  const c = spawnSync(process.execPath, [join(RAIZ, 'bin/panel.mjs'), 'cargar-prospectos', 'campanas/ejemplo.json', '--salida', sql], { cwd: RAIZ, encoding: 'utf8' });
  if (c.status !== 0) throw new Error(`cargar-prospectos falló:\n${c.stderr}`);
  wrangler(['d1', 'execute', 'prospeccion', '--local', '--persist-to', estado, '--file', sql]);

  const hash = await hashear(CLAVE);
  worker = spawn(
    process.execPath,
    [WRANGLER, 'dev', '--config', 'dist/server/wrangler.json', '--persist-to', estado, '--port', String(PUERTO), '--ip', '127.0.0.1', '--var', `ADMIN_CLAVE_HASH:${hash}`],
    { cwd: RAIZ, env: { ...process.env, CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );
  let log = '';
  worker.stdout.on('data', (d) => (log += d));
  worker.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${BASE}/admin/entrar`, { redirect: 'manual' });
      if (r.status === 200) return;
    } catch {
      /* todavía no escucha */
    }
    if (worker.exitCode !== null) break;
    await new Promise((ok) => setTimeout(ok, 500));
  }
  throw new Error(`El Worker no arrancó en ${BASE}.\n${log.slice(-2000)}`);
}

const pedir = (camino, { metodo = 'GET', origen = ORIGEN, cookie, cuerpo, cabeceras = {} } = {}) => {
  const h = { ...cabeceras };
  if (origen) h.Origin = origen;
  if (cookie) h.Cookie = cookie;
  return fetch(new URL(camino, BASE), { method: metodo, headers: h, body: cuerpo, redirect: 'manual' });
};
const formulario = (datos) => new URLSearchParams(datos);
const noindex = (r) => (r.headers.get('X-Robots-Tag') ?? '').includes('noindex');
const nostore = (r) => (r.headers.get('Cache-Control') ?? '').includes('no-store');

async function probar() {
console.log(`\nWorker: ${BASE}\n`);

console.log('=== 1. SIN SESIÓN ===\n');
{
  const raiz = await pedir('/');
  /* `/` es estático (se prerenderiza): una página que redirige a /admin. */
  const htmlRaiz = await raiz.text();
  caso('/ lleva al panel', raiz.status === 200 && htmlRaiz.includes('url=/admin'), String(raiz.status));
  const r = await pedir('/admin');
  caso('/admin sin sesión: 303 a entrar', r.status === 303 && r.headers.get('Location')?.startsWith('/admin/entrar'), `${r.status} ${r.headers.get('Location')}`);
  caso('…con noindex y no-store', noindex(r) && nostore(r));
  const e = await pedir('/admin/entrar');
  const html = await e.text();
  caso('/admin/entrar: 200', e.status === 200);
  caso('…con X-Robots-Tag noindex', noindex(e), e.headers.get('X-Robots-Tag'));
  caso('…con <meta name="robots" noindex>', /<meta name="robots" content="noindex/.test(html));
  caso('…con el nombre de astro.config.mjs', html.includes('Mi prospección'));
  caso('una subruta inventada también va a entrar', (await pedir('/admin/lo-que-sea')).status === 303);
  for (const c of ['/admin/prospectos', '/admin/prospectos/mapa', '/admin/prospectos/recursos', '/admin/prospectos/nuevo', '/admin/prospectos/embudo.csv']) {
    caso(`${c} sin sesión: 303`, (await pedir(c)).status === 303);
  }
}

console.log('\n=== 2. ORIGIN ===\n');
{
  const ajeno = await pedir('/admin/entrar', { metodo: 'POST', origen: 'https://malo.example', cuerpo: formulario({ clave: CLAVE }) });
  caso('POST a entrar con Origin ajeno: 403', ajeno.status === 403, String(ajeno.status));
  caso('…y no da cookie', !ajeno.headers.get('Set-Cookie'));
  const sin = await pedir('/admin/entrar', { metodo: 'POST', origen: null, cuerpo: formulario({ clave: CLAVE }) });
  caso('POST sin Origin: 403', sin.status === 403, String(sin.status));
}

console.log('\n=== 3. ENTRAR ===\n');
let cookie = '';
{
  const mal = await pedir('/admin/entrar', { metodo: 'POST', cuerpo: formulario({ clave: 'no-es' }) });
  const html = await mal.text();
  caso('clave mala: 400 y «Te quedan 9 intentos»', mal.status === 400 && html.includes('Te quedan 9 intentos'), `${mal.status}`);
  const bien = await pedir('/admin/entrar', { metodo: 'POST', cuerpo: formulario({ clave: CLAVE }) });
  const set = bien.headers.get('Set-Cookie') ?? '';
  caso('clave buena: 303 al panel', bien.status === 303 && bien.headers.get('Location') === '/admin', `${bien.status} ${bien.headers.get('Location')}`);
  caso('…con cookie panel_sesion HttpOnly, Secure, SameSite=Strict, Path=/admin', /^panel_sesion=[0-9a-f]{64}; HttpOnly; Secure; SameSite=Strict; Path=\/admin;/.test(set), set);
  cookie = set.split(';')[0];
}

console.log('\n=== 4. LA PORTADA ===\n');
{
  const r = await pedir('/admin', { cookie });
  const html = await r.text();
  caso('/admin con sesión: 200', r.status === 200, String(r.status));
  caso('…noindex y no-store', noindex(r) && nostore(r));
  caso('…saluda', /Buen[oa]s (días|tardes|noches)/.test(html));
  caso('…con el acento inyectado', html.includes('--p-acento:#2a9d8f'));
  caso('…el menú tiene Inicio y Prospectos', /href="\/admin"[^>]*>\s*Inicio\s*</.test(html) && /href="\/admin\/prospectos"[^>]*>\s*Prospectos\s*</.test(html));
  caso('…con los avisos de la prospección', html.includes('Prospectos para hoy') && html.includes('Llamadas por registrar'));
  caso('…sin enlace de soporte (no hay `marca.soporte`)', !html.includes('wa.me/'));
  caso('…con la línea de crédito', html.includes('https://16ballcreations.com'));
}

console.log('\n=== 5. PROSPECTOS (campaña de ejemplo inventada) ===\n');
{
  const pagina = async (c) => (await pedir(c, { cookie })).text();
  const post = (c, datos) => pedir(c, { metodo: 'POST', cookie, cuerpo: formulario(datos) });
  const versionDe = (html, accion) => new RegExp(`name="accion" value="${accion}"[^>]*><input type="hidden" name="version" value="(\\d+)"`).exec(html)?.[1];
  caso('sin sesión, /admin/prospectos va a entrar', (await pedir('/admin/prospectos')).status === 303);
  let r = await pedir('/admin/prospectos', { cookie });
  let html = await r.text();
  caso('/admin/prospectos: 200 con la campaña de ejemplo', r.status === 200 && html.includes('Barrio Ejemplo · dic 2026') && html.includes('Panadería La Espiga Inventada'));
  caso('…noindex y no-store', noindex(r) && nostore(r));
  caso('…con las etapas, los niveles y un solo menú («Prospectos» con su campaña, «Campañas», Nuevo y Excel a la derecha)', html.includes('Por contactar') && html.includes('Nivel 1') && html.includes('href="/admin/prospectos?c=') && html.includes('>Campañas<') && html.includes('class="p-menu__acciones"') && html.includes('Descargar en Excel') && !html.includes('pr-subnav'));
  caso('…y los rubros de la config como listas', html.includes('Comida y bebida') && html.includes('Belleza'));
  html = await pagina('/admin/prospectos?c=barrio-ejemplo-2026-12&nivel=2');
  caso('?nivel=2: solo la barbería', html.includes('Barbería Navaja de Prueba') && !html.includes('Panadería La Espiga Inventada'));
  html = await pagina('/admin/prospectos?c=barrio-ejemplo-2026-12&r=comida');
  caso('?r=comida: solo la panadería', html.includes('Panadería La Espiga Inventada') && !html.includes('Ferretería El Tornillo'));
  html = await pagina('/admin/prospectos?ver=hoy');
  caso('?ver=hoy sin campaña: «Para hoy, todas las campañas»', html.includes('Para hoy, todas las campañas'));
  html = await pagina('/admin/prospectos?c=barrio-ejemplo-2026-12&q=navaja');
  caso('buscar «navaja»', html.includes('Barbería Navaja de Prueba') && !html.includes('Panadería La Espiga Inventada'));

  html = await pagina('/admin/prospectos?c=barrio-ejemplo-2026-12');
  const id = /href="\/admin\/prospectos\/(\d+)"[^>]*>Panadería La Espiga Inventada/.exec(html)?.[1];
  r = await pedir(`/admin/prospectos/${id}`, { cookie });
  html = await r.text();
  caso('la ficha: 200 con el gancho, el mensaje y el historial', r.status === 200 && html.includes('dos nombres para el mismo lugar') && html.includes('Ya lo envié') && html.includes('Historial'));
  caso('…con el mapa apagado: sin Leaflet y con «Activar mapa»', !html.includes('pr-mini-datos') && !html.includes('leaflet') && html.includes('Activar mapa') && html.includes('1.200 seguidores'));
  r = await pedir('/admin/prospectos/mapa', { metodo: 'POST', cookie, cuerpo: formulario({ accion: 'activar', volver: `/admin/prospectos/${id}#ubicacion` }) });
  const setMapa = r.headers.get('Set-Cookie') ?? '';
  caso('«Activar mapa»: 303 de vuelta a la ficha y cookie panel_mapa HttpOnly', r.status === 303 && r.headers.get('Location') === `/admin/prospectos/${id}#ubicacion` && /panel_mapa=1;.*HttpOnly/i.test(setMapa), `${r.status} ${setMapa}`);
  r = await pedir('/admin/prospectos/mapa', { metodo: 'POST', cookie, cuerpo: formulario({ accion: 'activar', volver: '//malo.example/x' }) });
  caso('…un «volver» de otro sitio se ignora', r.status === 303 && (r.headers.get('Location') ?? '').startsWith('/admin/prospectos/mapa'), r.headers.get('Location'));
  const conMapa = `${cookie}; panel_mapa=1`;
  html = await (await pedir(`/admin/prospectos/${id}`, { cookie: conMapa })).text();
  caso('…con el mapa encendido: Leaflet con su huella', html.includes('integrity="sha256-') && html.includes('pr-mini-datos'));
  html = await (await pedir(`/admin/prospectos/${id}`, { cookie })).text();
  caso('una ficha que no existe: 404', (await pedir('/admin/prospectos/999999', { cookie })).status === 404);
  const v = /name="version" value="(\d+)"/.exec(html)?.[1];
  r = await post(`/admin/prospectos/${id}`, { accion: 'enviado', version: v, mensaje: 'Hola, soy Ana. Pasé por la panadería…' });
  caso('«Ya lo envié»: 303 a la ficha, #seguimiento', r.status === 303 && /\/admin\/prospectos\/\d+\?ok=enviado#seguimiento$/.test(r.headers.get('Location') ?? ''), r.headers.get('Location'));
  r = await post(`/admin/prospectos/${id}`, { accion: 'seguimiento', version: v, etapa: 'respondio' });
  caso('con la versión vieja: 409 y el aviso', r.status === 409 && (await r.text()).includes('Alguien guardó esto'));
  html = await pagina(`/admin/prospectos/${id}?ok=enviado`);
  caso('la ficha: «Contactado» y el seguimiento agendado', html.includes('Primer mensaje enviado: el seguimiento queda agendado.') && html.includes('Seguimiento si no responde'));
  r = await post(`/admin/prospectos/${id}`, { accion: 'agendar', version: versionDe(html, 'agendar'), fecha: '2026-12-12', hora: '10:30', medio: 'videollamada' });
  caso('agendar la llamada: 303 #llamada', r.status === 303 && (r.headers.get('Location') ?? '').endsWith('#llamada'));
  html = await pagina(`/admin/prospectos/${id}`);
  caso('…«Agendada» en la ficha, etapa Reunión', html.includes('data-llamada="agendada"') && html.includes('>Reunión</span>'));
  caso('…con las ofertas de la config y su precio', html.includes('Plan básico · $') && html.includes('A la medida'));
  r = await post(`/admin/prospectos/${id}`, { accion: 'registrar', version: versionDe(html, 'registrar'), asistio: 'si', duracion: '30', temperatura: 'caliente', resultado: 'sigue', oferta: 'basico', meta: 'Vender más pan' });
  caso('registrar la llamada: 303', r.status === 303);
  html = await pagina(`/admin/prospectos/${id}`);
  caso('…el historial dice «LLAMADA REALIZADA · 30 min» y sigue «Enviar la propuesta»', html.includes('LLAMADA REALIZADA · 30 min') && html.includes('Enviar la propuesta'));
  r = await post(`/admin/prospectos/${id}`, { accion: 'nivel', version: versionDe(html, 'nivel'), nivel: '3' });
  caso('cambiar el nivel: 303 #nivel', r.status === 303 && (r.headers.get('Location') ?? '').endsWith('#nivel'));
  html = await pagina(`/admin/prospectos/${id}`);
  html = await (await pedir(`/admin/prospectos/${id}`, { cookie: conMapa })).text();
  r = await post(`/admin/prospectos/${id}`, { accion: 'ubicar', version: versionDe(html, 'ubicar'), lat: '4.6102', lng: '-74.0823' });
  caso('ubicar a mano: 303', r.status === 303);
  r = await post(`/admin/prospectos/${id}`, { accion: 'evento', tipo: 'respuesta', texto: 'Contestó con un audio.' });
  caso('anotar: 303 #historial', r.status === 303 && (r.headers.get('Location') ?? '').endsWith('#historial'));
  r = await pedir(`/admin/prospectos/${id}`, { metodo: 'POST', cookie, origen: 'https://malo.example', cuerpo: formulario({ accion: 'evento', tipo: 'nota', texto: 'x' }) });
  caso('POST a la ficha con Origin ajeno: 403', r.status === 403);

  html = await pagina('/admin/prospectos/nuevo');
  caso('/admin/prospectos/nuevo: 200 con las campañas', html.includes('Barrio Ejemplo · dic 2026') && html.includes('+ Una campaña nueva'));
  r = await post('/admin/prospectos/nuevo', { campana: 'barrio-ejemplo-2026-12', negocio: '', categoria: 'Café escrito', nivel: '1' });
  html = await r.text();
  caso('sin negocio: 400 y lo escrito vuelve', r.status === 400 && html.includes('Falta el nombre del negocio') && html.includes('Café escrito'));
  r = await post('/admin/prospectos/nuevo', { campana: 'barrio-ejemplo-2026-12', negocio: 'Café de Prueba E2E', categoria: 'Café', canal: 'WhatsApp', enlace: '0000000000', nivel: '1' });
  caso('agregar un prospecto: 303 a su ficha, #ubicacion', r.status === 303 && /\/admin\/prospectos\/\d+\?ok=creado#ubicacion$/.test(r.headers.get('Location') ?? ''), r.headers.get('Location'));
  html = await pagina((r.headers.get('Location') ?? '').replace(/#.*/, ''));
  caso('…la ficha nueva: wa.me con el indicativo', html.includes('https://wa.me/570000000000') && html.includes('Prospecto agregado.'));

  r = await pedir('/admin/prospectos/mapa?c=barrio-ejemplo-2026-12', { cookie });
  html = await r.text();
  caso('/admin/prospectos/mapa apagado: 200, «Activar mapa» y sin puntos', r.status === 200 && html.includes('El mapa está apagado') && !html.includes('pr-mapa-datos'));
  r = await pedir('/admin/prospectos/mapa?c=barrio-ejemplo-2026-12', { cookie: `${cookie}; panel_mapa=1` });
  html = await r.text();
  caso('/admin/prospectos/mapa encendido: 200 con los puntos y el punto de partida', r.status === 200 && html.includes('id="pr-mapa-datos"') && html.includes('"origen":{"lat":4.6097') && html.includes('Apagar el mapa'));
  r = await pedir('/admin/prospectos/mapa', { metodo: 'POST', cookie, cuerpo: formulario({ accion: 'apagar' }) });
  caso('«Apagar el mapa»: 303 y borra la cookie', r.status === 303 && /panel_mapa=(deleted)?;.*(Max-Age=0|Expires=Thu, 01 Jan 1970)/.test(r.headers.get('Set-Cookie') ?? ''), r.headers.get('Set-Cookie'));
  caso('la lista dice «Descargar en Excel» y tiene «Campañas»', (await pagina('/admin/prospectos')).includes('Descargar en Excel'));

  /* Borrar un prospecto: el café agregado arriba. */
  html = await pagina('/admin/prospectos?c=barrio-ejemplo-2026-12&q=E2E');
  const idCafe = /href="\/admin\/prospectos\/(\d+)"[^>]*>Café de Prueba E2E/.exec(html)?.[1];
  html = await pagina(`/admin/prospectos/${idCafe}`);
  const vCafe = versionDe(html, 'borrar');
  r = await post(`/admin/prospectos/${idCafe}`, { accion: 'borrar', version: vCafe });
  caso('borrar sin confirmar: 400 y no borra', r.status === 400 && (await pedir(`/admin/prospectos/${idCafe}`, { cookie })).status === 200, String(r.status));
  r = await post(`/admin/prospectos/${idCafe}`, { accion: 'borrar', version: String(Number(vCafe) + 5), confirmar: '1' });
  caso('borrar con la versión vieja: 409', r.status === 409, String(r.status));
  r = await post(`/admin/prospectos/${idCafe}`, { accion: 'borrar', version: vCafe, confirmar: '1' });
  caso('borrar el prospecto: 303 a la lista con «borrado»', r.status === 303 && (r.headers.get('Location') ?? '').includes('ok=borrado'), r.headers.get('Location'));
  caso('…y su ficha ya no existe', (await pedir(`/admin/prospectos/${idCafe}`, { cookie })).status === 404);

  /* Campañas: editar la de ejemplo, crear una y borrarla con sus prospectos. */
  html = await pagina('/admin/prospectos/campanas');
  caso('/admin/prospectos/campanas: 200 con la de ejemplo', html.includes('Barrio Ejemplo · dic 2026') && html.includes('Borrar la campaña'));
  const vEj = /name="id" value="barrio-ejemplo-2026-12"[^>]*><input type="hidden" name="version" value="(\d+)"/.exec(html)?.[1];
  r = await post('/admin/prospectos/campanas', { accion: 'editar', id: 'barrio-ejemplo-2026-12', version: vEj, nombre: 'Barrio renombrado', lugar: 'Plaza' });
  caso('editar la campaña: 303', r.status === 303, String(r.status));
  html = await pagina('/admin/prospectos/campanas');
  caso('…con el nombre nuevo y «editada a mano»', html.includes('Barrio renombrado') && html.includes('editada a mano'));
  caso('…sin tocar el punto de partida', (await (await pedir('/admin/prospectos/mapa?c=barrio-ejemplo-2026-12', { cookie: `${cookie}; panel_mapa=1` })).text()).includes('"origen":{"lat":4.6097'));
  r = await post('/admin/prospectos/campanas', { accion: 'editar', id: 'barrio-ejemplo-2026-12', version: vEj, nombre: 'Otro' });
  caso('…con la versión vieja: 409', r.status === 409, String(r.status));
  r = await post('/admin/prospectos/nuevo', { campana: '__nueva', zona: 'Borrable', negocio: 'Tienda que se va', nivel: '1' });
  html = await pagina('/admin/prospectos/campanas');
  const borrable = /name="id" value="(borrable-[0-9-]+)"[^>]*><input type="hidden" name="version" value="(\d+)"/.exec(html);
  caso('una campaña nueva aparece con su prospecto', !!borrable && html.includes('1 prospecto'));
  r = await post('/admin/prospectos/campanas', { accion: 'borrar', id: borrable?.[1], version: borrable?.[2] });
  caso('borrar la campaña sin confirmar: 400', r.status === 400, String(r.status));
  r = await post('/admin/prospectos/campanas', { accion: 'borrar', id: borrable?.[1], version: borrable?.[2], confirmar: '1' });
  caso('borrar la campaña: 303 con «borrada»', r.status === 303 && (r.headers.get('Location') ?? '').includes('ok=borrada'), r.headers.get('Location'));
  html = await pagina('/admin/prospectos?q=Tienda que se va&ver=');
  const tras = await pagina('/admin/prospectos/campanas');
  caso('…y sus prospectos ya no están', !/value="borrable-/.test(tras) && !html.includes('>Tienda que se va</a>'));
  r = await pedir('/admin/prospectos/embudo.csv', { cookie });
  const bytesCsv = new Uint8Array(await r.arrayBuffer());
  const csv = new TextDecoder().decode(bytesCsv);
  caso('/admin/prospectos/embudo.csv: CSV con BOM y su cabecera', r.status === 200 && (r.headers.get('Content-Type') ?? '').startsWith('text/csv') && bytesCsv[0] === 0xef && csv.startsWith('campana,codigo,negocio'), csv.slice(0, 40));
  caso('…la llamada registrada con su oferta', csv.includes('Plan básico') && csv.includes('caliente'));
  caso('…no-store (es del panel)', nostore(r));

  html = await pagina('/admin/prospectos/recursos');
  caso('/admin/prospectos/recursos: los dos de la campaña', html.includes('Guion de la primera llamada') && html.includes('Notas de campo'));
  r = await pedir('/admin/prospectos/recursos/guion-ejemplo', { cookie });
  html = await r.text();
  caso('el guion: 200, Markdown a HTML, la tabla como <pre>', r.status === 200 && html.includes('<h2>Abrir</h2>') && /<pre>[^<]*Pregunta/.test(html));
  r = await post('/admin/prospectos/recursos', { titulo: 'Objeciones frecuentes', campana: '' });
  caso('crear un recurso: 303 a editarlo', r.status === 303 && (r.headers.get('Location') ?? '').includes('/admin/prospectos/recursos/objeciones-frecuentes?editar=1'), r.headers.get('Location'));
  html = await pagina('/admin/prospectos/recursos/objeciones-frecuentes?editar=1');
  const vr = /name="version" value="(\d+)"/.exec(html)?.[1];
  r = await post('/admin/prospectos/recursos/objeciones-frecuentes', { version: vr, titulo: 'Objeciones frecuentes', campana: '', cuerpo: '## «Es muy caro»\n\nPreguntar **para qué** lo quiere.\n\n<script>alert(1)</script>' });
  caso('guardar el recurso: 303', r.status === 303);
  html = await pagina('/admin/prospectos/recursos/objeciones-frecuentes');
  caso('…saneado (sin <script>)', html.includes('<strong>para qué</strong>') && !html.includes('<script>alert'));
  r = await post('/admin/prospectos/recursos/objeciones-frecuentes', { version: vr, titulo: 'x', campana: '', cuerpo: 'viejo' });
  caso('…con la versión vieja: 409', r.status === 409);
  caso('un recurso que no existe: 404', (await pedir('/admin/prospectos/recursos/no-existe', { cookie })).status === 404);
}

console.log('\n=== 6. SALIR ===\n');
{
  caso('salir con Origin ajeno: 403', (await pedir('/admin/salir', { metodo: 'POST', cookie, origen: 'https://malo.example' })).status === 403);
  const s = await pedir('/admin/salir', { metodo: 'POST', cookie });
  caso('salir: 303 a entrar y cookie vacía', s.status === 303 && /panel_sesion=;.*Max-Age=0/.test(s.headers.get('Set-Cookie') ?? ''), s.headers.get('Set-Cookie'));
  caso('la cookie vieja ya no entra', (await pedir('/admin', { cookie })).status === 303);
}

/* El último: deja bloqueada la única IP que hay (127.0.0.1) en esta D1 temporal. */
console.log('\n=== 7. LÍMITE DE INTENTOS ===\n');
{
  let ultimo;
  for (let i = 0; i < 10; i++) {
    ultimo = await pedir('/admin/entrar', { metodo: 'POST', cuerpo: formulario({ clave: `mala-${i}` }) });
  }
  caso('el décimo fallo avisa que hay que esperar', (await ultimo.text()).includes('Espera 15 minutos'));
  const once = await pedir('/admin/entrar', { metodo: 'POST', cuerpo: formulario({ clave: CLAVE }) });
  caso('bloqueada, ni la clave BUENA entra: 429', once.status === 429 && !once.headers.get('Set-Cookie'), String(once.status));
  const otra = await pedir('/admin/entrar', { metodo: 'POST', cuerpo: formulario({ clave: CLAVE }), cabeceras: { 'X-Forwarded-For': '10.9.9.9' } });
  caso('un X-Forwarded-For inventado NO salta el bloqueo', otra.status === 429, String(otra.status));
}
}

try {
  await arrancar();
  await probar();
} catch (e) {
  fallos++;
  console.error(`\n${e instanceof Error ? e.stack : e}`);
} finally {
  pararWorker();
  await new Promise((ok) => setTimeout(ok, 500));
  try {
    rmSync(estado, { recursive: true, force: true });
  } catch {
    /* workerd puede tardar en soltar los ficheros en Windows: es una carpeta temporal. */
  }
}

console.log(`\n${pasadas}/${pasadas + fallos} pruebas pasan (de punta a punta).`);
process.exit(fallos ? 1 : 0);
