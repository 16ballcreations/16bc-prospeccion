/**
 * probar-puerta.mjs — la puerta del panel, de verdad: el código de
 * src/nucleo/ compilado con esbuild y una base SQLite con las migraciones de
 * migrations/ aplicadas.
 *
 * Es la mitad «de comportamiento». La mitad estructural está en
 * `npm run verificar-puerta -- --codigo`.
 *
 * Uso: node pruebas/probar-puerta.mjs   (código 1 si algo falla)
 */

import { cargar, baseDePrueba, caso, resumir, usarEnv } from './util.mjs';

const P = await cargar('pruebas/entrada.ts');
const db = await baseDePrueba();
const CLAVE = 'clave-larga-de-prueba-123';
const HASH = await P.hashearClave(CLAVE);
const ORIGEN = 'https://ejemplo.co';

/* Los bindings llegan por `cloudflare:workers` (Astro 7): `locales` llena ese env y devuelve unos locals vacíos. */
const locales = (env = { DB: db, ADMIN_CLAVE_HASH: HASH }) => (usarEnv(env), {});
const pedir = (camino, { metodo = 'GET', origen, cookie } = {}) => {
  const h = new Headers();
  if (origen !== undefined) h.set('Origin', origen);
  if (cookie) h.set('Cookie', cookie);
  const url = new URL(camino, ORIGEN);
  return [new Request(url, { method: metodo, headers: h }), url];
};
const puerta = async (camino, op = {}, l = locales()) => {
  const [req, url] = pedir(camino, op);
  return { r: await P.pasarPuerta(req, url, l), l };
};

console.log('\n=== 1. QUÉ ES DEL PANEL ===\n');
caso('/admin es del panel', P.esRutaDelPanel('/admin'));
caso('/admin/ es del panel', P.esRutaDelPanel('/admin/'));
caso('/admin/prospectos es del panel', P.esRutaDelPanel('/admin/prospectos'));
caso('/administrar NO es del panel', !P.esRutaDelPanel('/administrar'));
caso('/prospectos NO es del panel', !P.esRutaDelPanel('/prospectos'));
caso('fuera del panel la puerta no hace nada', (await puerta('/')).r === null);

console.log('\n=== 2. FALLA CERRADO ===\n');
{
  const { r } = await puerta('/admin', {}, locales({ DB: db }));
  caso('sin ADMIN_CLAVE_HASH: 503', r?.status === 503);
  caso('…con noindex y no-store', r?.headers.get('X-Robots-Tag')?.includes('noindex') && r?.headers.get('Cache-Control')?.includes('no-store'));
}
{
  const { r } = await puerta('/admin', {}, locales({ ADMIN_CLAVE_HASH: HASH }));
  caso('sin binding DB: a entrar (303), no abre', r?.status === 303);
}

console.log('\n=== 3. ORIGIN EN TODO POST ===\n');
caso('POST sin Origin: 403', (await puerta('/admin/prospectos/nuevo', { metodo: 'POST' })).r?.status === 403);
caso('POST con Origin ajeno: 403', (await puerta('/admin/prospectos/nuevo', { metodo: 'POST', origen: 'https://malo.co' })).r?.status === 403);
caso('POST con Origin "null" (iframe con sandbox): 403', (await puerta('/admin/salir', { metodo: 'POST', origen: 'null' })).r?.status === 403);
caso('POST a /entrar con Origin ajeno: 403', (await puerta('/admin/entrar', { metodo: 'POST', origen: 'https://malo.co' })).r?.status === 403);
caso('POST a /entrar con Origin propio: pasa', (await puerta('/admin/entrar', { metodo: 'POST', origen: ORIGEN })).r === null);
caso('mismo host con :443 explícito cuenta como propio', (await puerta('/admin/entrar', { metodo: 'POST', origen: 'https://ejemplo.co:443' })).r === null);
caso('http en vez de https es OTRO origen: 403', (await puerta('/admin/entrar', { metodo: 'POST', origen: 'http://ejemplo.co' })).r?.status === 403);
caso('PUT: 405', (await puerta('/admin', { metodo: 'PUT', origen: ORIGEN })).r?.status === 405);
caso('DELETE: 405', (await puerta('/admin/prospectos', { metodo: 'DELETE', origen: ORIGEN })).r?.status === 405);

console.log('\n=== 4. SIN SESIÓN, A ENTRAR ===\n');
{
  const { r } = await puerta('/admin/prospectos?ver=hoy');
  caso('GET /admin/prospectos sin cookie: 303', r?.status === 303);
  caso('…a /admin/entrar conservando a dónde iba', r?.headers.get('Location') === '/admin/entrar?volver=%2Fadmin%2Fprospectos%3Fver%3Dhoy');
  caso('…con noindex', r?.headers.get('X-Robots-Tag')?.includes('noindex'));
}
caso('una subruta que no existe también va a entrar (no 404)', (await puerta('/admin/no-existe')).r?.status === 303);
caso('GET /admin/entrar pasa sin sesión', (await puerta('/admin/entrar')).r === null);
caso('GET /admin/entrar/ (con barra) pasa sin sesión', (await puerta('/admin/entrar/')).r === null);
caso('GET /admin/salir exige sesión', (await puerta('/admin/salir')).r?.status === 303);
caso('cookie basura: a entrar', (await puerta('/admin', { cookie: 'panel_sesion=<script>' })).r?.status === 303);
caso('cookie con forma buena pero inexistente: a entrar', (await puerta('/admin', { cookie: `panel_sesion=${'a'.repeat(64)}` })).r?.status === 303);
caso('una cookie con otro nombre no sirve', (await puerta('/admin', { cookie: `otra_sesion=${'a'.repeat(64)}` })).r?.status === 303);

console.log('\n=== 5. CON SESIÓN ===\n');
{
  const { id, cookie } = await P.abrirSesion(db, '1.2.3.4', 'prueba');
  caso('la cookie es HttpOnly, Secure, SameSite=Strict y Path=/admin', /HttpOnly; Secure; SameSite=Strict; Path=\/admin; Max-Age=2592000$/.test(cookie), cookie);
  caso('la cookie se llama panel_sesion', cookie.startsWith('panel_sesion='));
  const { r, l } = await puerta('/admin', { cookie: `otra=1; panel_sesion=${id}` });
  caso('con sesión válida, pasa', r === null);
  caso('…y deja la sesión en locals.panel', l.panel?.sesion?.id === id);
  caso('…sin renovar la cookie (le quedan 30 días)', !l.cookieRenovada);

  db.sqlite.prepare("UPDATE sesiones SET expires_at = datetime('now', '+2 hours') WHERE id = ?").run(id);
  const casi = await puerta('/admin', { cookie: `panel_sesion=${id}` });
  caso('si le queda menos de un día, se renueva', casi.r === null && /Max-Age=2592000/.test(casi.l.cookieRenovada ?? ''));

  db.sqlite.prepare("UPDATE sesiones SET expires_at = datetime('now', '-1 minute') WHERE id = ?").run(id);
  caso('sesión caducada: a entrar', (await puerta('/admin', { cookie: `panel_sesion=${id}` })).r?.status === 303);

  const otra = await P.abrirSesion(db, '1.2.3.4', 'prueba');
  caso('abrir sesión barre las caducadas', !db.sqlite.prepare('SELECT 1 FROM sesiones WHERE id = ?').get(id));
  await P.cerrarSesion(db, otra.id);
  caso('después de salir, la cookie ya no entra', (await puerta('/admin', { cookie: `panel_sesion=${otra.id}` })).r?.status === 303);
  caso('la cookie vacía tiene el mismo Path', P.cabeceraCookieVacia() === 'panel_sesion=; HttpOnly; Secure; SameSite=Strict; Path=/admin; Max-Age=0');
}

console.log('\n=== 6. A DÓNDE VOLVER (redirección abierta) ===\n');
caso('//malo.co no sale del sitio', P.destinoSeguro('//malo.co/admin') === '/admin');
caso('https://malo.co no sale del sitio', P.destinoSeguro('https://malo.co/admin') === '/admin');
caso('/administrar no cuenta como panel', P.destinoSeguro('/administrar') === '/admin');
caso('barra invertida rechazada', P.destinoSeguro('/admin\\@malo.co') === '/admin');
caso('volver a /entrar no hace bucle', P.destinoSeguro('/admin/entrar?x=1') === '/admin');
caso('una ruta del panel se respeta con su ?', P.destinoSeguro('/admin/prospectos?ver=hoy') === '/admin/prospectos?ver=hoy');
caso('vacío → portada del panel', P.destinoSeguro(null) === '/admin');

console.log('\n=== 7. LA CLAVE (PBKDF2) ===\n');
caso('la clave buena entra', await P.esLaClave(CLAVE, HASH));
caso('una clave mala no', !(await P.esLaClave('otra', HASH)));
caso('vacía no', !(await P.esLaClave('', HASH)));
caso('sin hash no', !(await P.esLaClave(CLAVE, undefined)));
caso('hash mal formado no', !(await P.esLaClave(CLAVE, 'pbkdf2$sha256$100000$xx')));
caso('el hash nuevo usa 100.000 iteraciones', HASH.startsWith('pbkdf2$sha256$100000$'));
{
  const avisar = console.error;
  console.error = () => {};
  const de210k = await P.hashearClave(CLAVE, 210_000);
  caso('un hash de 210.000 iteraciones se RECHAZA (Workers no lo admite)', !(await P.esLaClave(CLAVE, de210k)));
  console.error = avisar;
}

console.log('\n=== 8. LÍMITE DE INTENTOS ===\n');
{
  const ip = '9.9.9.9';
  for (let i = 0; i < 9; i++) await P.anotarIntento(db, ip, false);
  const nueve = await P.revisarIntentos(db, ip);
  caso('con 9 fallos queda 1 intento', !nueve.bloqueado && nueve.restantes === 1);
  await P.anotarIntento(db, ip, false);
  caso('con 10 fallos, bloqueado', (await P.revisarIntentos(db, ip)).bloqueado);
  caso('otra IP no está bloqueada', !(await P.revisarIntentos(db, '8.8.8.8')).bloqueado);
  db.sqlite.prepare("UPDATE intentos SET created_at = datetime('now', '-16 minutes') WHERE ip = ?").run(ip);
  caso('pasados 15 minutos, se puede volver a probar', !(await P.revisarIntentos(db, ip)).bloqueado);
  await P.anotarIntento(db, '7.7.7.7', false);
  await P.anotarIntento(db, '7.7.7.7', true);
  caso('un acierto limpia los fallos de su IP', (await P.revisarIntentos(db, '7.7.7.7')).fallos === 0);
  const sinBase = { prepare() { throw new Error('D1 caída'); } };
  const avisar = console.error;
  console.error = () => {};
  caso('si D1 falla al contar: BLOQUEADO (falla cerrado)', (await P.revisarIntentos(sinBase, ip)).bloqueado);
  console.error = avisar;
  caso('la IP sale de CF-Connecting-IP, no de X-Forwarded-For', P.ipDe(new Request('https://x', { headers: { 'CF-Connecting-IP': '1.1.1.1', 'X-Forwarded-For': '6.6.6.6' } })) === '1.1.1.1');
}

resumir('puerta');
