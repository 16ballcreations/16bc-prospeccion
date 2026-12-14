/**
 * env.d.ts — el contrato de `Astro.locals` y del módulo virtual de la configuración.
 */

/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /*
     * Los bindings NO están en `locals` (Astro 7 + adaptador 14): llegan por
     * `cloudflare:workers` y el contexto por `locals.cfContext`, que declara el
     * propio adaptador. El panel los lee solo en `src/nucleo/entorno.ts`.
     */
    /** La sesión del panel. La pone la puerta: dentro de /admin siempre existe. */
    panel?: { sesion: { id: string; expira: Date } };
    /** Cookie de sesión renovada; la entrega el middleware de la puerta. */
    cookieRenovada?: string;
  }
}

declare module 'virtual:panel/config' {
  const config: {
    marca: {
      nombre: string;
      logo: string | null;
      dominio: string;
      acento: string;
      acentoTexto: string;
      tintaSobreAcento: string;
      ajustado: boolean;
      contrasteTexto: number;
      contrasteBoton: number;
    };
    /** `null` si no se dio `marca.soporte`: el pie no lleva enlace de ayuda. */
    soporte: { whatsapp: string; mensaje: string } | null;
    panel: { prefijo: string; saludo: string | null; fuente: string | null };
    bindings: { db: string; secreto: string };
    regional: { locale: string; moneda: string; zona: string };
    prospectos: import('./prospectos/modelo').ConfigProspectos;
  };
  export default config;
}

/* Lo único que el panel usa de `cloudflare:workers`: los bindings y secretos.
   Los tipos completos están en @cloudflare/workers-types; aquí basta esto. */
declare module 'cloudflare:workers' {
  export const env: Record<string, unknown>;
}
