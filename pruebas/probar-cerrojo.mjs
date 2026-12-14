/**
 * probar-cerrojo.mjs — la auditoría y el cerrojo por versión, contra SQLite
 * real con las migraciones de migrations/.
 *
 * Lo que tiene que quedar demostrado: si otra pestaña guardó antes, el batch
 * entero se deshace (ni el cambio, ni la auditoría, ni lo que venga detrás) y
 * el motivo sale como 'conflicto'.
 *
 * Uso: node pruebas/probar-cerrojo.mjs
 */

import { cargar, baseDePrueba, caso, resumir } from './util.mjs';

const P = await cargar('pruebas/entrada.ts');
const db = await baseDePrueba();
const q = (sql, ...v) => db.sqlite.prepare(sql).get(...v);
const n = (sql, ...v) => Object.values(q(sql, ...v))[0];

db.sqlite.exec(`INSERT INTO campanas (id, nombre) VALUES ('prueba', 'Prueba');
  INSERT INTO prospectos (campana, codigo, negocio, etapa, nota) VALUES ('prueba', 'P001', 'Negocio uno', 'por_contactar', 'antes');
  INSERT INTO prospectos (campana, codigo, negocio, etapa, nota) VALUES ('prueba', 'P002', 'Negocio dos', 'por_contactar', NULL);`);

const editar = (version, nota, extra = []) =>
  P.guardar(db, [
    P.actualizarConVersion(db, 'prospectos', 1, version, { nota }),
    P.cerrojo(db, { entidad: 'prospecto', entidadId: 1, accion: 'editar', antes: { nota: 'lo-que-habia' } }),
    ...extra,
  ]);

console.log('\n=== 1. EL CAMINO BUENO ===\n');
{
  const r = await editar(1, 'primera');
  caso('guardar con la versión correcta: ok', r.ok === true, JSON.stringify(r));
  caso('el valor cambió', q('SELECT nota FROM prospectos WHERE id = 1').nota === 'primera');
  caso('la versión subió a 2', q('SELECT version FROM prospectos WHERE id = 1').version === 2);
  const a = q("SELECT * FROM auditoria WHERE entidad = 'prospecto' ORDER BY id DESC LIMIT 1");
  caso('hay fila de auditoría con entidad, id y acción', a?.entidad === 'prospecto' && a?.entidad_id === '1' && a?.accion === 'editar');
  caso('…con el estado anterior en JSON', JSON.parse(a?.antes ?? 'null')?.nota === 'lo-que-habia');
  caso('updated_at se tocó', !!q('SELECT updated_at FROM prospectos WHERE id = 1').updated_at);
}

console.log('\n=== 2. EL CONFLICTO ===\n');
{
  const auditoriasAntes = n('SELECT COUNT(*) FROM auditoria');
  const otraFila = P.actualizarConVersion(db, 'prospectos', 2, 1, { nota: 'no-debe-quedar' });
  const r = await editar(1, 'pestaña-vieja', [otraFila]);
  caso('guardar con versión vieja: no ok', r.ok === false);
  caso("…y el motivo es 'conflicto'", r.motivo === 'conflicto', JSON.stringify(r));
  caso('el valor NO cambió', q('SELECT nota FROM prospectos WHERE id = 1').nota === 'primera');
  caso('la versión sigue en 2', q('SELECT version FROM prospectos WHERE id = 1').version === 2);
  caso('no se escribió auditoría', n('SELECT COUNT(*) FROM auditoria') === auditoriasAntes);
  caso('lo que venía DETRÁS del cerrojo tampoco se aplicó', q('SELECT nota FROM prospectos WHERE id = 2').nota === null);
  caso('el texto para quien usa el panel existe', P.TEXTOS_FALLO.conflicto.includes('Recarga'));
}

console.log('\n=== 3. VARIAS FILAS A LA VEZ ===\n');
{
  const mover = (esperadas) =>
    P.guardar(db, [
      db.prepare("UPDATE prospectos SET etapa = 'contactado' WHERE etapa = 'por_contactar'"),
      P.cerrojo(db, { entidad: 'prospecto', entidadId: '1,2', accion: 'reordenar' }, esperadas),
    ]);
  caso('si cambian menos filas de las esperadas: conflicto', (await mover(3)).motivo === 'conflicto');
  caso('…y no cambió ninguna', n("SELECT COUNT(*) FROM prospectos WHERE etapa = 'por_contactar'") === 2);
  caso('con las esperadas: ok', (await mover(2)).ok === true);
}

console.log('\n=== 4. LO QUE NO SE DEJA ESCRIBIR ===\n');
const lanza = (fn) => {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
};
caso('entidad con mayúsculas: rechazada', lanza(() => P.auditar(db, { entidad: 'Prospecto', entidadId: 1, accion: 'editar' })));
caso('acción con espacios: rechazada', lanza(() => P.cerrojo(db, { entidad: 'prospecto', entidadId: 1, accion: 'borrar todo' })));
caso('tabla con SQL pegado: rechazada', lanza(() => P.actualizarConVersion(db, 'prospectos; DROP TABLE prospectos', 1, 1, { nota: 'x' })));
caso('columna con SQL pegado: rechazada', lanza(() => P.actualizarConVersion(db, 'prospectos', 1, 1, { 'nota = 1, version': 'x' })));
caso('los valores van por bind (una comilla no rompe nada)', (await editar(2, "O'Brien \"; DROP TABLE prospectos; --")).ok === true);
caso('…y se guardó tal cual', q('SELECT nota FROM prospectos WHERE id = 1').nota === "O'Brien \"; DROP TABLE prospectos; --");

console.log('\n=== 5. CLASIFICAR FALLOS ===\n');
{
  const r = await P.guardar(db, [
    db
      .prepare("INSERT INTO prospectos (campana, codigo, negocio, etapa) VALUES ('prueba', 'P001', 'Repetido', 'por_contactar')"),
  ]);
  caso("código repetido → 'repetido'", r.motivo === 'repetido', JSON.stringify(r));
  const avisar = console.error;
  console.error = () => {};
  caso("un CHECK cualquiera → 'error' (no se confunde con conflicto)", P.clasificarFallo(new Error('CHECK constraint failed: tipo')) === 'error');
  console.error = avisar;
  caso('el mensaje de D1 para el cerrojo se reconoce', P.clasificarFallo(new Error('D1_ERROR: NOT NULL constraint failed: auditoria.entidad: SQLITE_CONSTRAINT')) === 'conflicto');
}

resumir('cerrojo y auditoría');
