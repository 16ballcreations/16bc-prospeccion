/**
 * regional.ts — moneda, idioma y zona horaria de la configuración.
 *
 * Salen de `regional` en astro.config.mjs. Un precio `null` es «por confirmar».
 */

import config from 'virtual:panel/config';

export function formatearPrecio(valor: number | null | undefined, porConfirmar = 'Precio por confirmar'): string {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) return porConfirmar;
  return new Intl.NumberFormat(config.regional.locale, {
    style: 'currency',
    currency: config.regional.moneda,
    maximumFractionDigits: 0,
  }).format(valor);
}

/** Una fecha de D1 ('2026-11-20 14:03:00', UTC) en la zona y el idioma del sitio. */
export function formatearFecha(sqlite: string): string {
  const d = new Date(`${sqlite.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return sqlite;
  return new Intl.DateTimeFormat(config.regional.locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: config.regional.zona,
  }).format(d);
}

/** La hora local del sitio (0–23), para el saludo de la portada. */
export function horaLocal(): number {
  const h = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: config.regional.zona }).format(
    new Date(),
  );
  return Number(h) % 24;
}
