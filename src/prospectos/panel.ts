/**
 * panel.ts — lo que comparten las pantallas de la prospección: la config, el
 * contexto regional, los textos de los fallos y la elección de lista.
 */

import config from 'virtual:panel/config';
import { TEXTOS_FALLO } from '../nucleo/auditoria';
import type { Resultado } from './escribir';
import type { Lista } from './leer';
import { etiquetaRubro, hoyEn, type ConfigProspectos } from './modelo';

export const cfgProspectos = (): ConfigProspectos => {
  if (!config.prospectos) throw new Error('El módulo de prospectos no está activo.');
  return config.prospectos as ConfigProspectos;
};

/** Hoy en la zona del sitio y el idioma: lo que las escrituras necesitan. */
export const contexto = () => ({ hoy: hoyEn(config.regional.zona), locale: config.regional.locale });

export const textoDe = (r: Resultado) =>
  r.ok ? '' : (r.detalle ?? (r.motivo === 'no-existe' ? 'Ese prospecto ya no existe.' : r.motivo === 'invalido' ? 'Revisa los datos.' : TEXTOS_FALLO[r.motivo]));
export const estadoDe = (r: Resultado) => (r.ok ? 200 : r.motivo === 'conflicto' ? 409 : r.motivo === 'no-existe' ? 404 : 400);

/**
 * La lista elegida: `?l=campana|rubro` (el desplegable) o `?c=&r=` (los
 * enlaces). Lo desconocido cae en la primera lista: la campaña más nueva.
 * `campanas` viene ordenada de la más nueva a la más vieja.
 */
export function elegirLista(listas: Lista[], campanas: string[], q: URLSearchParams): { campana: string; rubro: string } {
  let c = q.get('c') ?? '';
  let r = q.get('r') ?? '';
  const l = q.get('l');
  if (l) [c = '', r = ''] = l.split('|');
  const hay = listas.some((x) => x.campana === c);
  if (hay && (!r || (r === '-' ? listas.some((x) => x.campana === c && x.rubro === null) : listas.some((x) => x.campana === c && x.rubro === r)))) {
    return { campana: c, rubro: r };
  }
  const primera = campanas.find((id) => listas.some((x) => x.campana === id)) ?? listas[0]?.campana ?? '';
  return { campana: primera, rubro: '' };
}

/** Las opciones del desplegable de listas: por rubro (si hay rubros) y después las campañas completas. */
export function gruposDeListas(
  cfg: ConfigProspectos,
  listas: Lista[],
  nombres: Map<string, string>,
  orden: string[],
): Array<{ etiqueta: string; opciones: Array<{ valor: string; etiqueta: string }> }> {
  const pos = (c: string) => (orden.indexOf(c) === -1 ? 1e6 : orden.indexOf(c));
  const nombre = (c: string) => nombres.get(c) ?? c;
  const grupos: Array<{ etiqueta: string; opciones: Array<{ valor: string; etiqueta: string }> }> = [];
  if (cfg.rubros.length) {
    for (const r of [...cfg.rubros.map((x) => x.id), null]) {
      const items = listas.filter((l) => l.rubro === r).sort((a, b) => pos(a.campana) - pos(b.campana));
      if (!items.length) continue;
      const total = items.reduce((s, l) => s + l.n, 0);
      grupos.push({
        etiqueta: `${etiquetaRubro(cfg, r)} (${total})`,
        opciones: items.map((l) => ({ valor: `${l.campana}|${r ?? '-'}`, etiqueta: `${nombre(l.campana)} (${l.n})` })),
      });
    }
  }
  const enteras = new Map<string, number>();
  for (const l of listas) enteras.set(l.campana, (enteras.get(l.campana) ?? 0) + l.n);
  grupos.push({
    etiqueta: cfg.rubros.length ? 'Campañas completas, todos los rubros' : 'Campañas',
    opciones: [...enteras].sort((a, b) => pos(a[0]) - pos(b[0])).map(([c, n]) => ({ valor: `${c}|`, etiqueta: `${nombre(c)} (${n})` })),
  });
  return grupos;
}

/** El texto de un nivel sobre su color: negro o blanco, el que más contraste dé. */
export function tintaSobre(hex: string | null): string {
  if (!hex) return 'var(--p-tinta)';
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  return (l + 0.05) / 0.05 > 1.05 / (l + 0.05) ? '#111111' : '#ffffff';
}

export const GEO: Record<string, string> = {
  exacta: 'En el punto exacto',
  aproximada: 'Aproximada',
  manual: 'Marcada a mano',
};

/** Las piezas de Leaflet (el mapa), con su huella: si el CDN cambiara un byte, no se ejecuta. */
export const LEAFLET = {
  css: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  cssIntegridad: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=',
  js: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  jsIntegridad: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=',
};

/**
 * El mapa no carga siempre: se enciende con «Activar mapa» y queda así en ese
 * navegador (una cookie, como la sesión: HttpOnly, SameSite=Strict, solo bajo
 * el panel). Apagado, ninguna página pide Leaflet ni las teselas.
 * Con `prospectos.mapa: false` en la config no existe ni el botón.
 */
export const COOKIE_MAPA = 'panel_mapa';

interface Galletas {
  get(nombre: string): { value: string } | undefined;
}

export const mapaActivo = (cookies: Galletas): boolean => !!cfgProspectos().mapa && cookies.get(COOKIE_MAPA)?.value === '1';
