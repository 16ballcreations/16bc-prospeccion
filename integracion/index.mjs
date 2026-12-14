/**
 * El panel de prospección, como integración de Astro.
 *
 *   // astro.config.mjs
 *   import panelProspeccion from './integracion/index.mjs';
 *   integrations: [panelProspeccion({ marca: { nombre, acento, dominio }, prospectos: { … } })]
 *
 * QUÉ HACE AL ARRANCAR
 * ===========================================================================
 *   1. Valida las opciones (integracion/config.mjs) y deriva los colores del
 *      acento (integracion/color.mjs).
 *   2. Registra las rutas del panel (integracion/rutas.mjs) con `injectRoute`,
 *      todas con `prerender: false`. Una ruta del panel prerenderizada saldría
 *      como fichero en dist/ y el borde la serviría sin pasar por la puerta.
 *   3. Registra la puerta (sesión, Origin, noindex) con `addMiddleware`, `pre`.
 *   4. Sirve la configuración a las páginas por el módulo virtual
 *      `virtual:panel/config` (sus tipos están en src/env.d.ts).
 *   5. Comprueba que el sitio usa `@astrojs/cloudflare`: sin Worker no hay D1
 *      ni puerta.
 *
 * Este fichero es JavaScript y no TypeScript porque Node lo carga al leer
 * `astro.config.mjs`, antes de que Vite exista. Lo que corre en el Worker sí
 * es TypeScript (src/): lo compila Vite.
 */

import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { leerOpciones } from './config.mjs';
import { RUTAS } from './rutas.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const NOMBRE = 'panel-prospeccion';
const aRuta = (rel) => join(RAIZ, rel).replace(/\\/g, '/');

const VIRTUAL_CONFIG = 'virtual:panel/config';

function pluginVirtual(config) {
  return {
    name: `${NOMBRE}:virtual`,
    resolveId(id) {
      return id === VIRTUAL_CONFIG ? `\0${VIRTUAL_CONFIG}` : undefined;
    },
    load(id) {
      return id === `\0${VIRTUAL_CONFIG}` ? `export default ${JSON.stringify(config, null, 2)};` : undefined;
    },
  };
}

/**
 * @param {import('./config.mjs').OpcionesPanel} opciones
 * @returns {import('astro').AstroIntegration}
 */
export default function panelProspeccion(opciones) {
  const config = leerOpciones(opciones);

  return {
    name: NOMBRE,
    hooks: {
      'astro:config:setup': ({ injectRoute, addMiddleware, updateConfig, logger }) => {
        const p = config.panel.prefijo;
        for (const [sub, archivo] of RUTAS) {
          injectRoute({ pattern: `${p}${sub}`, entrypoint: aRuta(archivo), prerender: false });
        }

        addMiddleware({ entrypoint: aRuta('src/middleware/puerta.ts'), order: 'pre' });

        updateConfig({ vite: { plugins: [pluginVirtual(config)] } });

        if (config.marca.ajustado) {
          logger.warn(
            `El acento ${config.marca.acento} no llega a 4,5:1 sobre el fondo del panel. ` +
              `Como texto se usa ${config.marca.acentoTexto} (${config.marca.contrasteTexto}:1); como relleno, el acento tal cual.`,
          );
        }
      },

      'astro:config:done': ({ config: astro, logger }) => {
        const adaptador = astro.adapter?.name;
        if (adaptador !== '@astrojs/cloudflare') {
          throw new Error(
            `[${NOMBRE}] El panel necesita el adaptador @astrojs/cloudflare (D1 y el Worker que corre la puerta). ` +
              `Este sitio tiene: ${adaptador ?? 'ninguno'}.`,
          );
        }
        logger.info(`Panel en ${config.panel.prefijo} para «${config.marca.nombre}».`);
      },
    },
  };
}

export { panelProspeccion };
