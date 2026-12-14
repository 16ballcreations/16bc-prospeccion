/**
 * intentos.ts — el límite de fuerza bruta: 10 fallos en 15 minutos por IP.
 *
 *   - Solo se cuentan los FALLOS y solo los recientes (ventana deslizante en el
 *     `WHERE`): no hay contador que reiniciar ni cron.
 *   - El acierto limpia los fallos de su IP: quien conoce la clave no queda
 *     bloqueado por sus propios dedos.
 *   - La tabla se barre desde aquí con probabilidad baja: el coste del barrido
 *     lo paga el mismo tráfico que la ensucia.
 *
 * Lo que NO es: protección contra un ataque desde muchas IPs. Contra eso
 * protege que la clave sea larga y al azar (`hash-clave` la genera así).
 */

import type { BaseEscritura } from './entorno';
import { mensaje } from './entorno';

export const MAX_FALLOS = 10;
export const MINUTOS_VENTANA = 15;

const PROB_BARRIDO = 0.05;
const DIAS_QUE_SE_GUARDAN = 1;

export interface EstadoIntentos {
  bloqueado: boolean;
  fallos: number;
  restantes: number;
}

/**
 * La IP según Cloudflare. `CF-Connecting-IP` la pone el borde y no se puede
 * falsificar desde fuera; `X-Forwarded-For` lo manda el cliente y solo se usa
 * en local, donde no hay borde. Sin ninguna, todo comparte una cuota: es el
 * lado seguro del error.
 */
export function ipDe(peticion: Request): string {
  return (
    peticion.headers.get('CF-Connecting-IP') ??
    peticion.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ??
    'desconocida'
  );
}

/**
 * ¿Puede esta IP seguir intentando? Se llama ANTES de derivar el hash, para
 * que el coste de PBKDF2 no sea un ataque de agotamiento. Si D1 falla,
 * devuelve BLOQUEADO: falla cerrado.
 */
export async function revisarIntentos(db: BaseEscritura, ip: string): Promise<EstadoIntentos> {
  try {
    const fila = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM intentos
          WHERE ip = ?1 AND ok = 0 AND created_at > datetime('now', ?2)`,
      )
      .bind(ip, `-${MINUTOS_VENTANA} minutes`)
      .first<{ n: number }>();
    const fallos = fila?.n ?? 0;
    return { bloqueado: fallos >= MAX_FALLOS, fallos, restantes: Math.max(0, MAX_FALLOS - fallos) };
  } catch (fallo) {
    console.error('[panel] no se pudo contar los intentos:', mensaje(fallo));
    return { bloqueado: true, fallos: MAX_FALLOS, restantes: 0 };
  }
}

/** Deja constancia de un intento. Nunca lanza. */
export async function anotarIntento(db: BaseEscritura, ip: string, ok: boolean): Promise<void> {
  try {
    await db.prepare('INSERT INTO intentos (ip, ok) VALUES (?1, ?2)').bind(ip, ok ? 1 : 0).run();
    if (ok) await db.prepare('DELETE FROM intentos WHERE ip = ?1 AND ok = 0').bind(ip).run();
    if (Math.random() < PROB_BARRIDO) {
      await db
        .prepare("DELETE FROM intentos WHERE created_at < datetime('now', ?1)")
        .bind(`-${DIAS_QUE_SE_GUARDAN} day`)
        .run();
    }
  } catch (fallo) {
    console.error('[panel] no se pudo anotar el intento:', mensaje(fallo));
  }
}
