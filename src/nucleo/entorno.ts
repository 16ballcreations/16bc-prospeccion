/**
 * entorno.ts — el ÚNICO sitio del panel que sabe dónde están los bindings.
 *
 * ASTRO 7 + `@astrojs/cloudflare` 14
 * ===========================================================================
 *   - Los bindings y secretos llegan por `import { env } from 'cloudflare:workers'`,
 *     igual en `astro dev` (que ya corre en workerd con @cloudflare/vite-plugin),
 *     en el build y en producción.
 *   - `Astro.locals.runtime` sigue existiendo pero sus getters LANZAN: no se
 *     toca nunca.
 *
 * Las funciones conservan el parámetro `locals` aunque `env` ya no salga de
 * ahí: si el adaptador vuelve a cambiar, el cambio vive solo aquí.
 *
 * TIPOS DE LA BASE: UNO PARA LEER Y OTRO PARA ESCRIBIR
 * ===========================================================================
 *   BaseLectura   all/first: sin `run`, así que lo que solo lee no puede
 *                 escribir aunque quiera.
 *   BaseEscritura añade run y batch.
 */

import config from 'virtual:panel/config';
import { env as envDelWorker } from 'cloudflare:workers';

export interface ResultadoEscritura {
  meta?: { changes?: number; last_row_id?: number };
}

export interface Sentencia {
  all<T = unknown>(): Promise<{ results: T[] }>;
  first<T = unknown>(): Promise<T | null>;
  run(): Promise<ResultadoEscritura>;
}

export interface SentenciaPreparada extends Sentencia {
  bind(...valores: unknown[]): Sentencia;
}

export interface BaseLectura {
  prepare(sql: string): {
    bind(...valores: unknown[]): Pick<Sentencia, 'all' | 'first'>;
  } & Pick<Sentencia, 'all' | 'first'>;
}

export interface BaseEscritura {
  prepare(sql: string): SentenciaPreparada;
  /** Transacción implícita: o entra todo o nada. D1 remoto no acepta BEGIN a mano. */
  batch(sentencias: Sentencia[]): Promise<ResultadoEscritura[]>;
}

/** Las variables y bindings del Worker. `locals` no se usa (ver la cabecera). */
export function envDe(_locals?: unknown): Record<string, unknown> | undefined {
  return envDelWorker as unknown as Record<string, unknown> | undefined;
}

/**
 * La base del panel. LANZA si no está.
 *
 * Que falte el binding es un error de configuración, no un fallo de la base, y
 * el mensaje lo dice. La puerta captura esto y lo trata como «no hay sesión»:
 * falla cerrado.
 */
export function baseDeDatos(locals: unknown): BaseEscritura {
  const db = envDe(locals)?.[config.bindings.db] as BaseEscritura | undefined;
  if (!db?.prepare) {
    throw new Error(
      `El binding ${config.bindings.db} (D1) no está disponible. Revisa \`d1_databases\` en wrangler.jsonc ` +
        'y que las migraciones estén aplicadas (npm run migrar:local).',
    );
  }
  return db;
}

/** Un secreto del Worker (`.dev.vars` en local, `wrangler secret put` en producción). */
export function secreto(locals: unknown, nombre: string): string | undefined {
  const v = envDe(locals)?.[nombre];
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

/** El mensaje de un error, sin reventar si no es un Error. */
export const mensaje = (e: unknown): string => (e instanceof Error ? e.message : String(e));
