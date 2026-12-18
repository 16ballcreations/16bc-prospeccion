/**
 * probar-cargar-prospectos.mjs — `cargar-prospectos` con la campaña inventada
 * de campanas/ejemplo.json.
 *
 *   - el comando escribe el .sql y no toca ninguna base;
 *   - el SQL entra en SQLite con las migraciones de migrations/;
 *   - recargar refresca la investigación y NO pisa lo trabajado en el panel;
 *   - los errores del JSON dicen qué prospecto está mal;
 *   - `bola` y `prioridad` se aceptan como alias de `nivel`.
 *
 * Uso: node pruebas/probar-cargar-prospectos.mjs
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { leerCampana, sqlDeCampana } from '../src/prospectos/plan.mjs';
import { baseDePrueba, caso, resumir, RAIZ } from './util.mjs';

const fijas = join(RAIZ, 'campanas');
const json = JSON.parse(readFileSync(join(fijas, 'ejemplo.json'), 'utf8'));
const lanza = (fn, re) => {
  try {
    fn();
    return false;
  } catch (e) {
    return re.test(e.message);
  }
};

console.log('\n=== 1. EL COMANDO ===\n');
const tmp = mkdtempSync(join(tmpdir(), 'prospectos-'));
const salida = join(tmp, 'campana.sql');
const out = execFileSync(process.execPath, [join(RAIZ, 'bin/panel.mjs'), 'cargar-prospectos', join(fijas, 'ejemplo.json'), '--salida', salida], {
  encoding: 'utf8',
});
caso('dice cuántos cargó', /4 prospectos y 2 recursos/.test(out));
const sql = readFileSync(salida, 'utf8');
caso('el .sql trae el upsert por campaña y código', /ON CONFLICT\(campana, codigo\)/.test(sql));
caso('el guion del .md viene dentro', /Escuchar más de lo que se habla/.test(sql));
caso('las comillas del texto van escapadas', /«La Espiga»/.test(sql) && !/[^']'[^',) ;\n]/.test(sql.replace(/'(?:[^']|'')*'/g, "''").replace(/^--.*$/gm, '')));
let fallo = '';
try {
  execFileSync(process.execPath, [join(RAIZ, 'bin/panel.mjs'), 'cargar-prospectos', join(fijas, 'no-existe.json')], { encoding: 'utf8', stdio: 'pipe' });
} catch (e) {
  fallo = String(e.stderr);
}
caso('un fichero que no existe: lo dice', /No existe/.test(fallo));

console.log('\n=== 2. APLICARLO ===\n');
const db = await baseDePrueba();
const q = (s, ...v) => db.sqlite.prepare(s).get(...v);
db.sqlite.exec(sql);
caso('la campaña con su punto de partida', q('SELECT origen_lat FROM campanas').origen_lat === 4.6097);
caso('4 prospectos «por contactar» salvo el descartado', q("SELECT COUNT(*) AS n FROM prospectos WHERE etapa = 'por_contactar'").n === 3 && q("SELECT etapa FROM prospectos WHERE codigo = 'P004'").etapa === 'descartado');
caso('`nivel` va a nivel_investigacion; el manual queda vacío', q("SELECT nivel_investigacion AS i, nivel AS m FROM prospectos WHERE codigo = 'P002'").i === 2 && q("SELECT nivel FROM prospectos WHERE codigo = 'P002'").nivel === null);
caso('la investigación queda como JSON', JSON.parse(q("SELECT investigacion FROM prospectos WHERE codigo = 'P001'").investigacion).perfiles.length === 1);
caso('sin lat/lng: sin punto ni geo', q("SELECT lat, geo FROM prospectos WHERE codigo = 'P003'").geo === null);

console.log('\n=== 3. RECARGAR NO PISA EL PANEL ===\n');
db.sqlite.exec(`UPDATE prospectos SET etapa = 'contactado', proxima_accion = 'Llamar', nivel = 3, mensaje = 'editado', mensaje_editado = 1,
  telefono = '111', contacto_editado = 1, lat = 1, lng = 2, geo = 'manual' WHERE codigo = 'P001'`);
db.sqlite.exec("INSERT INTO prospecto_eventos (prospecto_id, tipo, texto) SELECT id, 'nota', 'del panel' FROM prospectos WHERE codigo = 'P001'");
const otra = structuredClone(json);
otra.prospectos[0].negocio = 'Panadería La Espiga Inventada (nuevo nombre)';
otra.prospectos[0].mensaje = 'otro mensaje de la investigación';
otra.prospectos[0].telefono = '999';
otra.prospectos[0].puntaje = 50;
otra.prospectos[2].lat = 4.6;
otra.prospectos[2].lng = -74.08;
otra.prospectos.push({ codigo: 'P005', negocio: 'Floristería Nueva de Prueba', nivel: 2 });
otra.recursos[1].cuerpo = 'cambiado';
db.sqlite.exec(sqlDeCampana(leerCampana(otra), { leerArchivo: (r) => readFileSync(join(fijas, r), 'utf8') }));
const p1 = q("SELECT * FROM prospectos WHERE codigo = 'P001'");
caso('la investigación se refresca (negocio, puntaje)', p1.negocio.endsWith('(nuevo nombre)') && p1.puntaje === 50);
caso('la etapa, el próximo paso y el nivel a mano se quedan', p1.etapa === 'contactado' && p1.proxima_accion === 'Llamar' && p1.nivel === 3);
caso('el mensaje editado a mano se queda', p1.mensaje === 'editado');
caso('el contacto editado a mano se queda', p1.telefono === '111');
caso('el punto marcado a mano se queda', p1.lat === 1 && p1.geo === 'manual');
caso('el historial se queda', q("SELECT COUNT(*) AS n FROM prospecto_eventos WHERE texto = 'del panel'").n === 1);
caso('un prospecto sin punto lo recibe', q("SELECT geo FROM prospectos WHERE codigo = 'P003'").geo === 'exacta');
caso('el nuevo entra; ninguno se duplica', q('SELECT COUNT(*) AS n FROM prospectos').n === 5);
caso('el recurso se actualiza y sube de versión', q("SELECT cuerpo, version FROM recursos WHERE slug = 'notas-ejemplo'").version === 2);
db.sqlite.exec("UPDATE prospectos SET etapa = 'reunion' WHERE codigo = 'P004'");
db.sqlite.exec(sqlDeCampana(leerCampana(json), { leerArchivo: (r) => readFileSync(join(fijas, r), 'utf8') }));
caso('«descartar» no saca de su etapa a uno que ya se trabajó', q("SELECT etapa FROM prospectos WHERE codigo = 'P004'").etapa === 'reunion');
db.sqlite.exec("UPDATE campanas SET nombre = 'Renombrada en el panel', editada = 1");
db.sqlite.exec(sqlDeCampana(leerCampana(json), { leerArchivo: (r) => readFileSync(join(fijas, r), 'utf8') }));
caso('el nombre de la campaña editado en el panel se queda', q('SELECT nombre FROM campanas').nombre === 'Renombrada en el panel');

console.log('\n=== 4. UN RECURSO LARGO VA EN TROZOS ===\n');
const largo = 'x'.repeat(95_000);
const sqlLargo = sqlDeCampana(leerCampana({ campana: 'larga', prospectos: [], recursos: [{ slug: 'largo', titulo: 'Largo', cuerpo: largo }] }));
caso('3 sentencias de menos de 100 KB', sqlLargo.split('\n').every((l) => l.length < 100_000) && (sqlLargo.match(/UPDATE recursos SET cuerpo = cuerpo \|\|/g) ?? []).length === 2);
db.sqlite.exec(sqlLargo);
caso('el cuerpo entero llega a la base', q("SELECT length(cuerpo) AS n FROM recursos WHERE slug = 'largo'").n === 95_000);

console.log('\n=== 5. ERRORES DEL JSON ===\n');
const con = (cambio) => () => leerCampana({ ...structuredClone(json), ...cambio });
caso('campaña sin id: error', lanza(con({ campana: { nombre: 'X' } }), /campana\.id/));
caso('id con mayúsculas: error', lanza(con({ campana: 'Centro' }), /campana\.id/));
caso('sin `prospectos`: error', lanza(con({ prospectos: undefined }), /prospectos/));
caso('código repetido: dice cuál', lanza(con({ prospectos: [{ codigo: 'A1', negocio: 'x' }, { codigo: 'A1', negocio: 'y' }] }), /prospecto 2 \(A1\).*repetido/));
caso('sin negocio: dice cuál', lanza(con({ prospectos: [{ codigo: 'A1' }] }), /prospecto 1 \(A1\).*negocio/));
caso('nivel 100: error', lanza(con({ prospectos: [{ codigo: 'A1', negocio: 'x', nivel: 100 }] }), /nivel/));
caso('lat sin lng: error', lanza(con({ prospectos: [{ codigo: 'A1', negocio: 'x', lat: 4 }] }), /lat/));
caso('formato 2: error', lanza(con({ formato: 2 }), /Formato 2/));
caso('recurso sin cuerpo ni archivo: error', lanza(con({ recursos: [{ slug: 'a', titulo: 'A' }] }), /cuerpo/));
caso('etapa inicial con comilla: error', lanza(() => sqlDeCampana(leerCampana(json), { etapaInicial: "x'; DROP" }), /Etapa/));

console.log('\n=== 6. ALIAS: «bola» Y «prioridad» ===\n');
const viejo = leerCampana({ campana: 'vieja', prospectos: [{ codigo: 'A', negocio: 'a', bola: 1 }, { codigo: 'B', negocio: 'b', prioridad: 3 }, { codigo: 'C', negocio: 'c', prioridad: 'alta' }] });
caso('`bola: 1` → nivel 1', viejo.prospectos[0].nivel_investigacion === 1);
caso('`prioridad: 3` → nivel 3', viejo.prospectos[1].nivel_investigacion === 3);
caso('una `prioridad` que no es número se ignora', viejo.prospectos[2].nivel_investigacion === null);
caso('`campana` como texto vale', viejo.campana.id === 'vieja' && viejo.campana.nombre === 'vieja');

rmSync(tmp, { recursive: true, force: true });
resumir('cargar-prospectos');
