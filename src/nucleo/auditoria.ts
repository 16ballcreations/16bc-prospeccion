/**
 * auditoria.ts — qué se cambió, y el cerrojo por versión, como utilidades.
 *
 * El patrón de todas las escrituras del panel, sacado a funciones para no
 * reescribirlo en cada una.
 *
 * LAS TRES REGLAS
 * ===========================================================================
 * 1. **Todo cambio va en un `batch()` con su fila de auditoría.** `batch` es
 *    una transacción implícita (D1 remoto no acepta `BEGIN`): o entran el
 *    cambio y su registro, o ninguno.
 *
 * 2. **La concurrencia se decide en el `WHERE`, con `version`.**
 *    `UPDATE … SET …, version = version + 1 WHERE id = ? AND version = ?`.
 *    Si otra pestaña guardó antes, el `UPDATE` no toca ninguna fila.
 *
 * 3. **El cerrojo va JUSTO DESPUÉS del `UPDATE`, en el mismo batch.** Un batch
 *    no se detiene porque una sentencia no cambie nada: las siguientes se
 *    ejecutarían igual y pisarían lo del otro. Solo se deshace si algo FALLA.
 *    Así que la fila de auditoría hace de cerrojo:
 *
 *        INSERT INTO auditoria (entidad, …)
 *        VALUES (CASE WHEN changes() = 1 THEN 'producto' ELSE NULL END, …)
 *
 *    Si el UPDATE ganó, se escribe la auditoría. Si no tocó nada, intenta
 *    escribir `entidad = NULL`, el `NOT NULL` de la tabla lo rechaza y el
 *    batch entero se deshace. La decisión la toma la base en el mismo instante
 *    que el UPDATE: no hay ventana.
 *
 * `entidad` y `accion` son texto libre (los valida el código) y el cerrojo
 * usa el `NOT NULL` de `entidad` (migrations/0002_auditoria.sql).
 */

import type { BaseEscritura, Sentencia } from './entorno';
import { mensaje } from './entorno';

export interface DatosAuditoria {
  /** 'producto', 'variante', 'medio', 'contenido', 'ajuste'… Minúsculas y guiones. */
  entidad: string;
  /** TEXT a propósito: unas entidades tienen id numérico y otras de texto. */
  entidadId: string | number;
  /** 'crear', 'editar', 'archivar', 'restaurar', 'borrar', 'reordenar', 'publicar', 'despublicar', 'subir'… */
  accion: string;
  /** El estado anterior (se guarda como JSON). Es lo que permite deshacer a mano. */
  antes?: unknown;
  nota?: string | null;
}

const PALABRA = /^[a-z][a-z0-9-]{0,39}$/;
const IDENTIFICADOR = /^[a-z_][a-z0-9_]*$/;

function comprobarPalabra(campo: string, valor: string): void {
  if (!PALABRA.test(valor)) {
    throw new Error(`auditoria.${campo} tiene que ser una palabra en minúsculas («${valor}»).`);
  }
}

const aJson = (v: unknown): string | null => (v === undefined || v === null ? null : JSON.stringify(v));

/** Una fila de auditoría, para poner en un batch. */
export function auditar(db: BaseEscritura, d: DatosAuditoria): Sentencia {
  comprobarPalabra('entidad', d.entidad);
  comprobarPalabra('accion', d.accion);
  return db
    .prepare('INSERT INTO auditoria (entidad, entidad_id, accion, antes, nota) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(d.entidad, String(d.entidadId), d.accion, aJson(d.antes), d.nota ?? null);
}

/**
 * La fila de auditoría que hace de CERROJO. Va inmediatamente después del
 * UPDATE con `version`: `changes()` habla de la última sentencia.
 *
 * `cambiosEsperados` es 1 para un UPDATE por id (lo normal). Para un UPDATE
 * que toca varias filas a la vez, pasa cuántas tienen que cambiar.
 */
export function cerrojo(db: BaseEscritura, d: DatosAuditoria, cambiosEsperados = 1): Sentencia {
  comprobarPalabra('entidad', d.entidad);
  comprobarPalabra('accion', d.accion);
  if (!Number.isInteger(cambiosEsperados) || cambiosEsperados < 1) throw new Error('cambiosEsperados >= 1');
  return db
    .prepare(
      `INSERT INTO auditoria (entidad, entidad_id, accion, antes, nota)
       VALUES (CASE WHEN changes() = ?6 THEN ?1 ELSE NULL END, ?2, ?3, ?4, ?5)`,
    )
    .bind(d.entidad, String(d.entidadId), d.accion, aJson(d.antes), d.nota ?? null, cambiosEsperados);
}

/**
 * `UPDATE <tabla> SET … , version = version + 1 WHERE id = ? AND version = ?`.
 *
 * `tabla` y las columnas vienen del código del módulo, nunca de la petición:
 * aun así se validan como identificadores, porque son lo único que va pegado
 * al SQL. Los valores van todos por `bind`.
 */
export function actualizarConVersion(
  db: BaseEscritura,
  tabla: string,
  id: string | number,
  versionEsperada: number,
  campos: Record<string, unknown>,
  opciones: { tocarFecha?: boolean; columnaVersion?: string } = {},
): Sentencia {
  const cv = opciones.columnaVersion ?? 'version';
  if (!IDENTIFICADOR.test(tabla)) throw new Error(`Tabla no válida: ${tabla}`);
  if (!IDENTIFICADOR.test(cv)) throw new Error(`Columna de versión no válida: ${cv}`);
  const columnas = Object.keys(campos);
  for (const c of columnas) if (!IDENTIFICADOR.test(c)) throw new Error(`Columna no válida: ${c}`);
  const sets = columnas.map((c, i) => `${c} = ?${i + 3}`);
  /* Otra columna de versión (p. ej. `version_variantes`): un bloque de la
     ficha no choca con otro que se edita a la vez. */
  sets.push(`${cv} = ${cv} + 1`);
  if (opciones.tocarFecha ?? true) sets.push("updated_at = datetime('now')");
  return db
    .prepare(`UPDATE ${tabla} SET ${sets.join(', ')} WHERE id = ?1 AND ${cv} = ?2`)
    .bind(id, versionEsperada, ...columnas.map((c) => campos[c]));
}

export type MotivoFallo = 'conflicto' | 'repetido' | 'referencia' | 'error';
export type ResultadoGuardar = { ok: true } | { ok: false; motivo: MotivoFallo };

/**
 * Corre el batch y traduce el fallo a algo que el panel sabe explicar.
 *
 * D1 no da códigos de error tipados: se mira el texto de SQLite, que es estable
 * desde hace años. Si cambiara, cae en 'error' («no se pudo guardar,
 * inténtalo otra vez»): degrada al mensaje genérico, nunca a guardar mal.
 */
export async function guardar(db: BaseEscritura, sentencias: Sentencia[]): Promise<ResultadoGuardar> {
  if (typeof db.batch !== 'function') throw new Error('La base no ofrece batch(): no se puede guardar sin transacción.');
  try {
    await db.batch(sentencias);
    return { ok: true };
  } catch (fallo) {
    return { ok: false, motivo: clasificarFallo(fallo) };
  }
}

export function clasificarFallo(fallo: unknown): MotivoFallo {
  const m = mensaje(fallo);
  if (/NOT NULL constraint failed/i.test(m) && /auditoria\.entidad/i.test(m)) return 'conflicto';
  if (/UNIQUE constraint failed/i.test(m)) return 'repetido';
  if (/FOREIGN KEY constraint failed/i.test(m)) return 'referencia';
  console.error('[panel] guardar falló:', m);
  return 'error';
}

/** Lo que el panel le dice a quien lo usa según el motivo. */
export const TEXTOS_FALLO: Record<MotivoFallo, string> = {
  conflicto: 'Alguien guardó esto mientras lo editabas (quizá en otra pestaña). Recarga la página para ver la versión nueva.',
  repetido: 'Ya existe otro con ese nombre o dirección.',
  referencia: 'No se puede: hay otras cosas que dependen de esto.',
  error: 'No se pudo guardar en este momento. Inténtalo otra vez en un minuto.',
};
