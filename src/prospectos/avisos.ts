/**
 * avisos.ts — lo que la prospección aporta a «Lo que necesita atención».
 */

import config from 'virtual:panel/config';
import { contar, type Aviso } from '../nucleo/avisos';
import { rutaPanel } from '../nucleo/ruta';
import { PASOS } from './escribir';
import { etapasCerradas, hoyEn, type ConfigProspectos } from './modelo';

export default async function avisosDeProspectos(locals: unknown): Promise<Aviso[]> {
  const cfg = config.prospectos as ConfigProspectos | null;
  if (!cfg) return [];
  const hoy = hoyEn(config.regional.zona);
  const [ganado, descartado] = etapasCerradas(cfg);
  const lista = rutaPanel('/prospectos');
  return Promise.all([
    contar(
      locals,
      { clave: 'prospectos-hoy', titulo: 'Prospectos para hoy', detalle: 'Su próximo paso es hoy o ya pasó.', href: `${lista}?ver=hoy` },
      'SELECT COUNT(*) AS n FROM prospectos WHERE proxima_fecha IS NOT NULL AND proxima_fecha <= ?1 AND etapa NOT IN (?2, ?3)',
      hoy,
      ganado,
      descartado,
    ),
    contar(
      locals,
      {
        clave: 'prospectos-llamadas',
        titulo: 'Llamadas por registrar',
        detalle: 'Ya pasó su fecha: anota cómo fue.',
        href: `${lista}?ver=hoy`,
      },
      'SELECT COUNT(*) AS n FROM prospectos WHERE proxima_accion = ?1 AND proxima_fecha < ?2',
      PASOS.registrar,
      hoy,
    ),
  ]);
}
