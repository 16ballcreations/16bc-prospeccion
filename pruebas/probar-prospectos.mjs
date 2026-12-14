/**
 * probar-prospectos.mjs — la prospección contra SQLite real (núcleo + prospectos).
 *
 *   - las opciones: valores por defecto neutros y los errores de config;
 *   - el modelo: niveles, rubros, enlaces, fechas, CSV, Markdown saneado;
 *   - la lista: filtros por campaña, rubro, nivel, etapa, texto y «para hoy»;
 *   - la ficha: cada acción con su cerrojo por versión y su historial;
 *   - la llamada: agendar y registrar (sigue, lo piensa, no encaja, no asistió);
 *   - el alta a mano, los recursos y los avisos de la portada.
 *
 * Uso: node pruebas/probar-prospectos.mjs
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { leerOpciones } from '../integracion/config.mjs';
import { leerCampana, sqlDeCampana } from '../src/prospectos/plan.mjs';
import { cargar, baseDePrueba, caso, resumir, usarEnv, CONFIG, RAIZ } from './util.mjs';

const MARCA = { nombre: 'Panel de prueba', acento: '#e63946', soporte: '570000000000', dominio: 'ejemplo.co', logo: '/logo.svg' };
const opciones = (prospectos = {}) => leerOpciones({ marca: MARCA, prospectos });
const lanza = (fn, re) => {
  try {
    fn();
    return false;
  } catch (e) {
    return re.test(e.message);
  }
};

console.log('\n=== 1. OPCIONES ===\n');
const def = opciones().prospectos;
caso('sin opciones: 7 etapas, 4 niveles, nuevo = 2', def.etapas.length === 7 && def.niveles.length === 4 && def.nivelNuevo === 2);
caso('los niveles se llaman «Nivel 1…3» y «Descartado»', def.niveles.map((n) => n.etiqueta).join('|') === 'Nivel 1|Nivel 2|Nivel 3|Descartado');
caso('ninguna opción se llama «bola»', !/bola/i.test(JSON.stringify(def)));
caso('sin `prospectos`, valen los valores por defecto', leerOpciones({ marca: MARCA }).prospectos.etapas.length === 7);
caso('una opción de primer nivel desconocida: error', lanza(() => leerOpciones({ marca: MARCA, modulos: [] }), /modulos/));
caso('sin soporte: el pie no lleva enlace', leerOpciones({ marca: { ...MARCA, soporte: undefined } }).soporte === null);
caso('etapa sin tipo «ganado»: error', lanza(() => opciones({ etapas: [{ id: 'a', etiqueta: 'A', tipo: 'inicio' }] }), /ganado|tipo/));
caso('dos niveles que descartan: error', lanza(() => opciones({ niveles: [{ id: 1, etiqueta: 'A', descarta: true }, { id: 2, etiqueta: 'B', descarta: true }] }), /descarta/));
caso('nivel con id 100: error', lanza(() => opciones({ niveles: [{ id: 100, etiqueta: 'X' }] }), /niveles/));
caso('nivelNuevo que no existe: error', lanza(() => opciones({ nivelNuevo: 7 }), /nivelNuevo/));
caso('mapa: false lo apaga', opciones({ mapa: false }).prospectos.mapa === null);
caso('una opción desconocida: error con su nombre', lanza(() => opciones({ bolas: [] }), /bolas/));

const P = opciones({
  rubros: [
    { id: 'comida', etiqueta: 'Comida', palabras: ['panadería', 'café'] },
    { id: 'belleza', etiqueta: 'Belleza', palabras: ['barbería', 'peluquería'] },
  ],
  llamada: { ofertas: [{ id: 'basico', nombre: 'Plan básico', precio: 500000 }] },
});
const cfg = P.prospectos;
const D = await cargar('pruebas/entrada-prospectos.ts', { ...CONFIG, prospectos: cfg });
const db = await baseDePrueba();
usarEnv({ DB: db });
const q = (sql, ...v) => db.sqlite.prepare(sql).get(...v);
const n = (sql, ...v) => Object.values(q(sql, ...v))[0];
const ctx = { hoy: '2026-12-10', locale: 'es-CO' };

console.log('\n=== 2. MODELO ===\n');
caso('el nivel elegido a mano gana', D.nivelEfectivo(cfg, 3, 1).id === 3);
caso('sin manual: el de la investigación', D.nivelEfectivo(cfg, null, 1).id === 1);
caso('sin ninguno: el de un prospecto nuevo', D.nivelEfectivo(cfg, null, null).id === 2);
caso('un nivel que ya no existe en la config: el de uno nuevo', D.nivelEfectivo(cfg, 42, null).id === 2);
caso('rubro por palabra, sin tildes ni mayúsculas', D.rubroDe(cfg, 'PANADERIA y Cafetería') === 'comida');
caso('rubro: ninguna palabra → null', D.rubroDe(cfg, 'Ferretería') === null);
caso('número de 10 cifras → wa.me con indicativo', D.enlaceDeChat('000 000 0001', '57') === 'https://wa.me/570000000001');
caso('un enlace queda igual', D.enlaceDeChat('https://wa.me/1', '57') === 'https://wa.me/1');
caso('@usuario → enlace de su red', D.enlaceDePerfil('@ejemplo', 'https://www.instagram.com/') === 'https://www.instagram.com/ejemplo');
caso('javascript: no es enlace', !D.esEnlace('javascript:alert(1)'));
caso('dos días hábiles desde un viernes: martes', D.masDiasHabiles('2026-12-11', 2) === '2026-12-15');
caso('30 de febrero no es fecha', !D.fechaValida('2026-02-30'));
caso('hoy en Bogotá a las 02:00 UTC es ayer', D.hoyEn('America/Bogota', new Date('2026-12-10T02:00:00Z')) === '2026-12-09');
caso('campaña «Centro Histórico» → centro-historico-2026-12', D.idDeCampana('Centro Histórico', '2026-12-10') === 'centro-historico-2026-12');
caso('CSV: =fórmula lleva apóstrofo', D.celdaCsv('=1+1') === "'=1+1");
caso('CSV: comillas y comas entre comillas', D.celdaCsv('a, "b"') === '"a, ""b"""');
const html = D.markdownDeRecurso('# Título\n\n| a | b |\n|---|---|\n| <x> | 2 |\n\n<script>alert(1)</script>\n\n**negrita**');
caso('Markdown: # baja a h2 (el h1 es de la página)', /<h2>Título<\/h2>/.test(html) && !/<h1/.test(html));
caso('Markdown: la tabla va como <pre> escapado', /<pre>[^]*&lt;x&gt;[^]*<\/pre>/.test(html));
caso('Markdown: sin <script>', !/<script/i.test(html) && /<strong>negrita<\/strong>/.test(html));

console.log('\n=== 3. CARGAR LA CAMPAÑA DE EJEMPLO ===\n');
const fijas = join(RAIZ, 'campanas');
db.sqlite.exec(
  sqlDeCampana(leerCampana(JSON.parse(readFileSync(join(fijas, 'ejemplo.json'), 'utf8'))), {
    leerArchivo: (r) => readFileSync(join(fijas, r), 'utf8'),
  }),
);
const C = 'barrio-ejemplo-2026-12';
caso('4 prospectos y 2 recursos', n('SELECT COUNT(*) FROM prospectos') === 4 && n('SELECT COUNT(*) FROM recursos') === 2);
caso('rellenar rubros: 4 revisados', (await D.rellenarRubros(db, cfg)) === 4);
caso('la panadería es «comida»; la ferretería queda en ""', q("SELECT rubro FROM prospectos WHERE codigo = 'P001'").rubro === 'comida' && q("SELECT rubro FROM prospectos WHERE codigo = 'P003'").rubro === '');
caso('rellenar otra vez: nada que hacer', (await D.rellenarRubros(db, cfg)) === 0);
const listas = await D.leerListas(db);
caso('listas: la campaña por rubro', listas.some((l) => l.campana === C && l.rubro === 'comida'));
const sel = D.elegirLista(listas, [C], new URLSearchParams('l=' + encodeURIComponent(`${C}|belleza`)));
caso('elegir ?l=campaña|rubro', sel.campana === C && sel.rubro === 'belleza');
caso('elegir algo que no existe: la primera campaña', D.elegirLista(listas, [C], new URLSearchParams('c=otra')).campana === C);

console.log('\n=== 4. LA LISTA ===\n');
const lista = (f = {}) => D.listaProspectos(db, cfg, { campana: C, rubro: '', nivel: null, etapa: '', hoy: false, texto: '', ...f }, ctx.hoy);
let filas = await lista();
caso('toda la campaña, por nivel y puesto', filas.map((f) => f.codigo).join(',') === 'P001,P002,P003,P004');
caso('filtro de nivel 2', (await lista({ nivel: 2 })).map((f) => f.codigo).join() === 'P002');
caso('filtro de rubro «belleza»', (await lista({ rubro: 'belleza' })).map((f) => f.codigo).join() === 'P002');
caso('filtro «sin rubro» (-)', (await lista({ rubro: '-' })).map((f) => f.codigo).sort().join() === 'P003,P004');
caso('la cadena con «descartar» nace descartada', (await lista({ etapa: 'descartado' })).map((f) => f.codigo).join() === 'P004');
caso('buscar «navaja»', (await lista({ texto: 'navaja' })).map((f) => f.codigo).join() === 'P002');
caso('buscar con % no es comodín', (await lista({ texto: '%' })).length === 0);
const cuentas = await D.cuentasDeLista(db, cfg, { campana: C, rubro: '' }, ctx.hoy);
caso('cuentas por etapa: 3 por contactar, 1 descartado, 0 hoy', cuentas.porEtapa.por_contactar === 3 && cuentas.porEtapa.descartado === 1 && cuentas.hoy === 0);

console.log('\n=== 5. LA FICHA ===\n');
const id = q("SELECT id FROM prospectos WHERE codigo = 'P001'").id;
const ficha = () => D.prospectoPorId(db, id);
const accion = async (a, f) => D.aplicarAccion(db, cfg, await ficha(), a, { version: String((await ficha()).version), ...f }, ctx);
let r = await accion('mensaje', { mensaje: 'Hola, soy Ana. Pasé por la panadería…' });
caso('editar el primer mensaje: queda marcado a mano', r.ok && (await ficha()).mensaje_editado === 1);
r = await D.aplicarAccion(db, cfg, await ficha(), 'mensaje', { version: '1', mensaje: 'otro' }, ctx);
caso('con la versión vieja: conflicto y nada cambia', !r.ok && r.motivo === 'conflicto' && (await ficha()).mensaje.startsWith('Hola, soy Ana'));
r = await accion('enviado', { mensaje: 'Hola, soy Ana. Pasé por la panadería…' });
let p = await ficha();
caso('«Ya lo envié»: contactado, seguimiento en 3 días', r.ok && p.etapa === 'contactado' && p.proxima_accion === D.PASOS.seguimiento && p.proxima_fecha === '2026-12-13');
caso('enviado: un evento de mensaje y uno de etapa', n("SELECT COUNT(*) FROM prospecto_eventos WHERE prospecto_id = ? AND tipo IN ('mensaje','etapa')", id) === 2);
r = await accion('mensaje', { mensaje: 'cambiado después' });
caso('después de enviado, el mensaje queda fijo', r.ok && (await ficha()).mensaje.startsWith('Hola, soy Ana'));
r = await accion('seguimiento', { etapa: 'respondio', proxima_accion: 'Llamar', proxima_fecha: '2026-12-09' });
caso('seguimiento: etapa y próximo paso', r.ok && (await ficha()).etapa === 'respondio');
caso('para hoy: P001 (su fecha ya pasó)', (await lista({ hoy: true })).map((f) => f.codigo).join() === 'P001');
caso('para hoy de todas las campañas (campaña vacía)', (await lista({ campana: '', hoy: true })).length === 1);
r = await accion('seguimiento', { etapa: 'respondio', proxima_accion: 'Llamar', proxima_fecha: '2026-02-30' });
caso('fecha que no existe: inválido', !r.ok && r.motivo === 'invalido' && r.ancla === '#seguimiento');
r = await accion('nivel', { nivel: '3' });
caso('nivel a mano: 3, la investigación sigue en 1', r.ok && (await ficha()).nivel === 3 && (await ficha()).nivel_investigacion === 1);
caso('nivel: un evento «Nivel: Nivel 1 → Nivel 3»', !!q("SELECT 1 FROM prospecto_eventos WHERE prospecto_id = ? AND texto LIKE 'Nivel: Nivel 1 → Nivel 3%'", id));
r = await accion('nivel', { reset: '1' });
caso('volver al de la investigación', r.ok && (await ficha()).nivel === null);
r = await accion('nivel', { nivel: '77' });
caso('un nivel que no existe: inválido', !r.ok && r.motivo === 'invalido');
r = await accion('ubicar', { lat: '4.61', lng: '-74.08' });
caso('ubicar: geo manual', r.ok && (await ficha()).geo === 'manual');
r = await accion('ubicar', { lat: '999', lng: '0' });
caso('ubicar fuera del mundo: inválido', !r.ok);
r = await accion('contacto', { canal: 'WhatsApp', enlace: '000 000 0009', direccion: 'Calle nueva 1', instagram: '@espiga.nueva' });
p = await ficha();
caso('contacto: wa.me, @ → enlace, marcado a mano', r.ok && p.enlace === 'https://wa.me/570000000009' && p.instagram === 'https://www.instagram.com/espiga.nueva' && p.contacto_editado === 1);
caso('contacto: la dirección editada cambia su fuente', p.dir_fuente === 'editada en el panel');
r = await accion('notas', { gancho: 'Nuevo gancho', nota: '' });
caso('notas: editadas a mano', r.ok && (await ficha()).notas_editadas === 1 && (await ficha()).nota === null);
const v0 = (await ficha()).version;
r = await D.aplicarAccion(db, cfg, await ficha(), 'evento', { tipo: 'respuesta', texto: 'Dijo que sí le interesa.' }, ctx);
caso('anotar: sin versión, no la sube', r.ok && (await ficha()).version === v0);
r = await D.aplicarAccion(db, cfg, await ficha(), 'evento', { tipo: 'respuesta', texto: '  ' }, ctx);
caso('anotar vacío: inválido', !r.ok);
r = await accion('volar', {});
caso('acción desconocida: inválido', !r.ok && r.motivo === 'invalido');
caso('cada acción con versión dejó su auditoría', n("SELECT COUNT(*) FROM auditoria WHERE entidad = 'prospecto' AND entidad_id = ?", String(id)) >= 9);

console.log('\n=== 6. LA LLAMADA ===\n');
r = await accion('agendar', { fecha: '2026-12-12', hora: '10:30', medio: 'llamada' });
p = await ficha();
caso('agendar: etapa reunión, registrar el 12', r.ok && p.etapa === 'reunion' && p.proxima_accion === D.PASOS.registrar && p.proxima_fecha === '2026-12-12');
let ev = await D.eventosDe(db, id);
caso('la última llamada está agendada', D.ultimaLlamada(ev)?.datos.estado === 'agendada');
r = await accion('agendar', { fecha: '2026-12-12', hora: '25:00' });
caso('hora imposible: inválido', !r.ok);
r = await accion('registrar', { asistio: 'si', duracion: '25', temperatura: 'caliente', resultado: 'sigue', meta: 'Vender más', oferta: 'basico' });
p = await ficha();
caso('«Sigue»: el siguiente paso de la config en 2 días hábiles', r.ok && p.proxima_accion === 'Enviar la propuesta' && p.proxima_fecha === '2026-12-14');
ev = await D.eventosDe(db, id);
const ultima = D.ultimaLlamada(ev);
caso('el registro guarda la oferta y la temperatura', ultima?.datos.oferta === 'basico' && ultima?.datos.temperatura === 'caliente');
caso('el resumen dice «LLAMADA REALIZADA · 25 min»', /^LLAMADA REALIZADA · 25 min/.test(ultima?.evento.texto ?? ''));
const id2 = q("SELECT id FROM prospectos WHERE codigo = 'P002'").id;
const p2 = async () => D.prospectoPorId(db, id2);
r = await D.aplicarAccion(db, cfg, await p2(), 'registrar', { version: '1', asistio: 'no' }, ctx);
caso('no se presentó: reagendar mañana, pasa a reunión', r.ok && (await p2()).proxima_accion === D.PASOS.reagendar && (await p2()).etapa === 'reunion');
r = await D.aplicarAccion(db, cfg, await p2(), 'registrar', { version: String((await p2()).version), asistio: 'si', resultado: 'no_encaja' }, ctx);
caso('«No encaja»: descartado, sin próximo paso', r.ok && (await p2()).etapa === 'descartado' && (await p2()).proxima_accion === null);

console.log('\n=== 7. ALTA A MANO ===\n');
r = await D.crearProspecto(db, cfg, { campana: C, negocio: 'Café de Prueba', categoria: 'Café', enlace: '0000000002', nivel: '1' }, ctx);
let nuevo = await D.prospectoPorId(db, r.id);
caso('alta: N001, al final de la lista, rubro «comida»', r.ok && nuevo.codigo === 'N001' && nuevo.puesto === 5 && nuevo.rubro === 'comida');
caso('alta: nivel 1 elegido a mano, por contactar', nuevo.nivel === 1 && nuevo.etapa === 'por_contactar');
caso('alta: evento y auditoría', n('SELECT COUNT(*) FROM prospecto_eventos WHERE prospecto_id = ?', r.id) === 1 && !!q("SELECT 1 FROM auditoria WHERE entidad = 'prospecto' AND accion = 'crear'"));
r = await D.crearProspecto(db, cfg, { campana: C, negocio: 'Otro' }, ctx);
caso('el siguiente es N002', (await D.prospectoPorId(db, r.id)).codigo === 'N002');
r = await D.crearProspecto(db, cfg, { campana: D.NUEVA_CAMPANA, zona: 'Centro Histórico', negocio: 'Librería', nivel: '9' }, ctx);
nuevo = await D.prospectoPorId(db, r.id);
caso('campaña nueva: centro-historico-2026-12, «Centro Histórico · 2026-12»', nuevo.campana === 'centro-historico-2026-12' && q('SELECT nombre FROM campanas WHERE id = ?', nuevo.campana).nombre === 'Centro Histórico · 2026-12');
caso('el nivel que descarta nace descartado', nuevo.etapa === 'descartado');
caso('sin negocio: inválido', !(await D.crearProspecto(db, cfg, { campana: C, negocio: ' ' }, ctx)).ok);
caso('campaña que no existe: inválido', (await D.crearProspecto(db, cfg, { campana: 'no-existe', negocio: 'X' }, ctx)).motivo === 'invalido');

console.log('\n=== 8. RECURSOS ===\n');
const recursos = await D.leerRecursos(db);
caso('2 recursos de la campaña', recursos.length === 2 && recursos.every((x) => x.campana === C));
let rr = await D.crearRecurso(db, { titulo: 'Guion de la primera llamada', campana: null, cuerpo: '' });
caso('título repetido: slug con -2', rr.ok && rr.id === 'guion-de-la-primera-llamada');
rr = await D.crearRecurso(db, { titulo: 'Guion de la primera llamada', campana: null, cuerpo: '' });
caso('otro igual: -2', rr.id === 'guion-de-la-primera-llamada-2');
rr = await D.guardarRecurso(db, 'guion-de-la-primera-llamada', 1, { titulo: 'Guion', campana: C, cuerpo: '## Hola\r\n' });
caso('guardar: CRLF → LF, versión 2', rr.ok && q("SELECT cuerpo, version FROM recursos WHERE slug = 'guion-de-la-primera-llamada'").version === 2);
rr = await D.guardarRecurso(db, 'guion-de-la-primera-llamada', 1, { titulo: 'Guion', campana: null, cuerpo: 'viejo' });
caso('guardar con la versión vieja: conflicto', !rr.ok && rr.motivo === 'conflicto');
rr = await D.borrarRecurso(db, 'guion-de-la-primera-llamada-2', 1);
caso('borrar', rr.ok && !q("SELECT 1 FROM recursos WHERE slug = 'guion-de-la-primera-llamada-2'"));

console.log('\n=== 9. MAPA, EMBUDO Y AVISOS ===\n');
const mapa = await D.prospectosDelMapa(db, { campana: C, rubro: '' });
caso('el mapa trae los de la campaña, con y sin punto', mapa.length === 6 && mapa.some((m) => m.lat === null));
const embudo = await D.datosDelEmbudo(db);
caso('embudo: todos los prospectos y sus llamadas', embudo.prospectos.length === 7 && embudo.llamadas.length >= 3);
const avisos = await D.avisosDeProspectos({});
caso('aviso «para hoy» enlaza a ?ver=hoy', avisos.find((a) => a.clave === 'prospectos-hoy')?.href.endsWith('/prospectos?ver=hoy'));
caso('aviso de llamadas por registrar: 0 (la de P001 ya se registró)', avisos.find((a) => a.clave === 'prospectos-llamadas')?.cuenta === 0);
db.sqlite.prepare("UPDATE prospectos SET proxima_accion = ?, proxima_fecha = '2026-01-01' WHERE codigo = 'P003'").run(D.PASOS.registrar);
caso('una llamada vencida sin registrar: 1', (await D.avisosDeProspectos({})).find((a) => a.clave === 'prospectos-llamadas')?.cuenta === 1);
caso('tinta sobre un color claro: oscura', D.tintaSobre('#e9c46a') !== D.tintaSobre('#3d3d45'));

resumir('prospectos');
