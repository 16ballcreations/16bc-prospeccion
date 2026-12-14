/**
 * avisos.ts — las tarjetas de «Lo que necesita atención» en la portada.
 *
 * NADA INVENTADO: solo `COUNT` sobre D1. Un número plausible que no sale de
 * la base sería peor que ninguno. Los avisos de la prospección están en
 * src/prospectos/avisos.ts.
 */

import { baseDeDatos } from './entorno';

export interface Aviso {
  clave: string;
  titulo: string;
  /** Qué significa y qué hacer. Con fallo, la portada lo sustituye. */
  detalle: string;
  /** `null` si no se pudo contar. */
  cuenta: number | null;
  /** A dónde lleva la tarjeta cuando hay algo pendiente. */
  href: string;
  fallo?: boolean;
}

/** Ejecuta un `COUNT` y lo convierte en aviso; si falla, aviso de fallo. */
export async function contar(
  locals: unknown,
  base: Omit<Aviso, 'cuenta' | 'fallo'>,
  sql: string,
  ...valores: unknown[]
): Promise<Aviso> {
  try {
    const fila = await baseDeDatos(locals)
      .prepare(sql)
      .bind(...valores)
      .first<{ n: number }>();
    return { ...base, cuenta: fila?.n ?? 0 };
  } catch (fallo) {
    console.error(`[panel] aviso «${base.clave}» no se pudo contar:`, fallo instanceof Error ? fallo.message : fallo);
    return { ...base, cuenta: null, fallo: true };
  }
}
