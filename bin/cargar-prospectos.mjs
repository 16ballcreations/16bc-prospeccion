/**
 * cargar-prospectos — pasa una campaña en JSON a D1, como SQL.
 *
 *   npm run cargar-prospectos -- campanas/centro.json [--salida tmp/prospectos-centro.sql]
 *   npx wrangler d1 execute prospeccion --local --file tmp/prospectos-centro.sql
 *
 * Escribe un .sql y no toca la base. Así se
 * revisa antes y el mismo fichero vale para local y remoto. El formato está en
 * docs/campanas.md y hay un ejemplo inventado en campanas/ejemplo.json.
 *
 * Si el sitio cambió los ids de las etapas de tipo «inicio» o «descartado»,
 * se pasan con --etapa-inicial y --etapa-descartado.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { leerCampana, sqlDeCampana } from '../src/prospectos/plan.mjs';

export async function cargarProspectos(o) {
  const origen = o._[0];
  if (!origen) throw new Error('Uso: npm run cargar-prospectos -- <campana.json> [--salida tmp/prospectos.sql] [--etapa-inicial por_contactar] [--etapa-descartado descartado]');
  const ruta = resolve(process.cwd(), origen);
  if (!existsSync(ruta)) throw new Error(`No existe ${origen}.`);
  let json;
  try {
    json = JSON.parse(readFileSync(ruta, 'utf8').replace(/^﻿/, ''));
  } catch (e) {
    throw new Error(`${origen} no es JSON válido: ${e instanceof Error ? e.message : e}`);
  }
  const datos = leerCampana(json);
  const carpeta = dirname(ruta);
  const sql = sqlDeCampana(datos, {
    etapaInicial: typeof o['etapa-inicial'] === 'string' ? o['etapa-inicial'] : undefined,
    etapaDescartado: typeof o['etapa-descartado'] === 'string' ? o['etapa-descartado'] : undefined,
    fecha: new Date().toISOString().slice(0, 10),
    leerArchivo: (rel) => {
      const r = resolve(carpeta, rel);
      if (!existsSync(r)) throw new Error(`El recurso apunta a ${rel}, que no existe (la ruta es relativa al JSON).`);
      return readFileSync(r, 'utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    },
  });
  const salida = resolve(process.cwd(), typeof o.salida === 'string' ? o.salida : join('tmp', `prospectos-${datos.campana.id}.sql`));
  mkdirSync(dirname(salida), { recursive: true });
  writeFileSync(salida, sql);
  console.log(`${datos.prospectos.length} prospectos y ${datos.recursos.length} recursos de «${datos.campana.nombre}» → ${salida}`);
  console.log(`\nAplícalo:\n  npx wrangler d1 execute prospeccion --local --file ${salida}\n  npx wrangler d1 execute prospeccion --remote --file ${salida}`);
  return 0;
}
