#!/usr/bin/env node
/**
 * panel.mjs — los comandos del panel. Se corren con npm desde la raíz:
 *
 *   npm run hash-clave
 *   npm run poner-clave -- <worker> [--produccion] [--generar]
 *   npm run cargar-prospectos -- <campana.json> [--salida tmp/prospectos.sql]
 *   npm run verificar-puerta [-- --codigo]
 *
 * o directamente: node bin/panel.mjs <comando> [opciones].
 */

import { hashClave } from './hash-clave.mjs';
import { ponerClave } from './poner-clave.mjs';
import { verificarPuerta } from './verificar-puerta.mjs';
import { cargarProspectos } from './cargar-prospectos.mjs';

const [comando, ...resto] = process.argv.slice(2);

/** --clave valor  /  --bandera */
function opciones(args) {
  const o = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('--')) {
      o._.push(a);
      continue;
    }
    const nombre = a.slice(2);
    const siguiente = args[i + 1];
    if (siguiente === undefined || siguiente.startsWith('--')) o[nombre] = true;
    else {
      o[nombre] = siguiente;
      i++;
    }
  }
  return o;
}

const COMANDOS = {
  'hash-clave': hashClave,
  'poner-clave': ponerClave,
  'verificar-puerta': verificarPuerta,
  'cargar-prospectos': cargarProspectos,
};

const fn = COMANDOS[comando];
if (!fn) {
  console.log(`Uso:
  npm run hash-clave
      Genera una clave al azar y su hash para ADMIN_CLAVE_HASH (.dev.vars en local).

  npm run poner-clave -- <worker> [--produccion] [--generar]
      Pide la clave oculta, calcula el hash, lo comprueba y se lo da a wrangler
      (secret put) por la entrada estándar: sin copiar, sin espacios, sin BOM.
      Un Worker que no acaba en -dev o -pruebas necesita --produccion.

  npm run verificar-puerta [-- --codigo]
      Después de \`astro build\`: comprueba que ninguna página del panel salió como
      fichero estático (el borde la serviría sin pasar por la puerta). Con --codigo
      revisa el código fuente en vez de dist/.

  npm run cargar-prospectos -- campanas/centro.json [--salida tmp/prospectos.sql]
      Convierte una campaña en JSON a SQL para D1 (no toca la base). Recargar no
      pisa lo trabajado en el panel. Con --etapa-inicial y --etapa-descartado si
      cambiaste esas etapas.
`);
  process.exit(comando ? 1 : 0);
}

try {
  const codigo = await fn(opciones(resto));
  process.exit(codigo ?? 0);
} catch (e) {
  console.error(`\n${e instanceof Error ? e.message : e}\n`);
  process.exit(1);
}
