/**
 * <prefijo>/prospectos/embudo.csv — una fila por prospecto, para la revisión
 * semanal del embudo: etapa, nivel, la llamada agendada y cómo salió.
 *
 * Con BOM y fin de línea CRLF: Excel lo abre con tildes. Una celda que empieza
 * por = + - @ lleva un apóstrofo delante (no se ejecuta como fórmula).
 */
import type { APIRoute } from 'astro';
import { baseDeDatos, mensaje } from '../../../nucleo/entorno';
import { cabecerasPanel } from '../../../nucleo/puerta';
import { datosDelEmbudo } from '../../../prospectos/leer';
import { celdaCsv, etiquetaEtapa, nivelEfectivo, type DatosLlamada } from '../../../prospectos/modelo';
import { cfgProspectos, contexto } from '../../../prospectos/panel';

export const prerender = false;

export const GET: APIRoute = async ({ locals }) => {
  const cfg = cfgProspectos();
  try {
    const { prospectos, llamadas } = await datosDelEmbudo(baseDeDatos(locals));
    const agendadas = new Map<number, DatosLlamada>();
    const registradas = new Map<number, DatosLlamada>();
    for (const l of llamadas) {
      try {
        const d = JSON.parse(l.datos) as DatosLlamada;
        (d.estado === 'agendada' ? agendadas : registradas).set(l.prospecto_id, d);
      } catch {
        /* una fila rota no tumba el CSV */
      }
    }
    const oferta = (id: unknown) => cfg.llamada.ofertas.find((o) => o.id === id)?.nombre ?? (id ? String(id) : '');
    const cabeza = ['campana', 'codigo', 'negocio', 'rubro', 'etapa', 'nivel', 'proxima_accion', 'proxima_fecha', 'llamada_agendada', 'asistio', 'temperatura', 'resultado', 'oferta', 'alta'];
    const filas = prospectos.map((p) => {
      const a = agendadas.get(p.id);
      const r = registradas.get(p.id);
      return [
        p.campana,
        p.codigo,
        p.negocio,
        p.rubro ?? '',
        etiquetaEtapa(cfg, p.etapa),
        nivelEfectivo(cfg, p.nivel, p.nivel_investigacion).etiqueta,
        p.proxima_accion,
        p.proxima_fecha,
        a?.fecha ?? '',
        r?.asistio ?? '',
        r?.temperatura ?? '',
        r?.resultado ?? '',
        oferta(r?.oferta),
        p.created_at.slice(0, 10),
      ]
        .map(celdaCsv)
        .join(',');
    });
    return new Response(`﻿${[cabeza.join(','), ...filas].join('\r\n')}\r\n`, {
      headers: cabecerasPanel({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="embudo-${contexto().hoy}.csv"`,
      }),
    });
  } catch (fallo) {
    console.error('[prospectos] embudo:', mensaje(fallo));
    return new Response('No se pudo leer el embudo. Inténtalo otra vez en un minuto.', {
      status: 503,
      headers: cabecerasPanel({ 'Content-Type': 'text/plain; charset=utf-8' }),
    });
  }
};
