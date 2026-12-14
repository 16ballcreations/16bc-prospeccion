/**
 * modelo.ts — las reglas de la prospección, sin base y sin Astro: qué etapa es
 * cuál, el nivel que manda, el rubro de una categoría, los enlaces de chat
 * y de perfil, las fechas en la zona del sitio y el Markdown de los recursos.
 * Probadas en pruebas/probar-prospectos.mjs.
 *
 * Todo lo configurable (etapas, canales, rubros, ofertas) llega en `cfg`, la
 * config del módulo ya comprobada por integracion/prospectos.mjs.
 */

import { escapar } from '../nucleo/escapar';
import { markdownASanado } from '../nucleo/markdown';
import { sanearHtml } from '../nucleo/sanear';

export interface Etapa {
  id: string;
  etiqueta: string;
  tipo: 'inicio' | 'contactado' | 'respondio' | 'reunion' | 'propuesta' | 'ganado' | 'descartado' | null;
}
export interface Nivel {
  id: number;
  etiqueta: string;
  color: string | null;
  descarta: boolean;
}
export interface ConfigProspectos {
  etapas: Etapa[];
  niveles: Nivel[];
  nivelNuevo: number;
  canales: string[];
  rubros: Array<{ id: string; etiqueta: string; palabras: string[] }>;
  llamada: {
    medios: Array<{ id: string; etiqueta: string }>;
    ofertas: Array<{ id: string; nombre: string; precio: number | null }>;
    siguientePaso: string;
  };
  plazos: { seguimiento: number; trasLlamada: number; loPiensa: number; reagendar: number };
  mapa: { centro: [number, number]; zoom: number; pais: string | null; ciudad: string | null } | null;
  indicativo: string;
  textos: { nivel: string; oferta: string };
}

/* ------------------------------------------------------------------ etapas */

/** La etapa que cumple un papel del flujo. Las obligatorias siempre existen (lo comprueba la config). */
export function etapaDe(cfg: ConfigProspectos, tipo: NonNullable<Etapa['tipo']>): string {
  return cfg.etapas.find((e) => e.tipo === tipo)?.id ?? '';
}

export const etiquetaEtapa = (cfg: ConfigProspectos, id: string) => cfg.etapas.find((e) => e.id === id)?.etiqueta ?? id;

/** Las etapas que terminan el seguimiento: ganado y descartado no tienen «próximo paso». */
export const etapasCerradas = (cfg: ConfigProspectos) => [etapaDe(cfg, 'ganado'), etapaDe(cfg, 'descartado')];

/**
 * Las etapas ANTES de la llamada: al agendarla o registrarla, el prospecto
 * pasa a «reunión». Son las que van antes en la lista, y también la de
 * descartado (una llamada con alguien descartado lo reabre).
 */
export function etapasAntesDeLaLlamada(cfg: ConfigProspectos): string[] {
  const pos = cfg.etapas.findIndex((e) => e.tipo === 'reunion');
  return [...cfg.etapas.slice(0, pos).map((e) => e.id), etapaDe(cfg, 'descartado')];
}

/* ------------------------------------------------------------- niveles */

/** El que manda: el elegido a mano, si no el de la investigación, si no el de un prospecto nuevo. */
export function nivelEfectivo(cfg: ConfigProspectos, manual: number | null | undefined, investigacion: number | null | undefined): Nivel {
  const de = (id: number | null | undefined) => (id === null || id === undefined ? undefined : cfg.niveles.find((p) => p.id === id));
  return de(manual) ?? de(investigacion) ?? de(cfg.nivelNuevo) ?? cfg.niveles[0]!;
}

/** La misma regla en SQL, para filtrar y ordenar. Los ids son enteros comprobados: van pegados sin riesgo. */
export function sqlNivel(cfg: ConfigProspectos): string {
  const conocidas = cfg.niveles.map((p) => p.id).join(', ');
  return (
    `(CASE WHEN nivel IN (${conocidas}) THEN nivel ` +
    `WHEN nivel_investigacion IN (${conocidas}) THEN nivel_investigacion ELSE ${cfg.nivelNuevo} END)`
  );
}

/** El orden de la lista de niveles, en SQL: el primero de la config va primero. */
export function sqlOrdenNivel(cfg: ConfigProspectos): string {
  const p = sqlNivel(cfg);
  return `(CASE ${p} ${cfg.niveles.map((x, i) => `WHEN ${x.id} THEN ${i}`).join(' ')} ELSE ${cfg.niveles.length} END)`;
}

export const nivelQueDescarta = (cfg: ConfigProspectos) => cfg.niveles.find((p) => p.descarta) ?? null;

/* ------------------------------------------------------------------ rubros */

export function normalizar(s: unknown): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * El rubro de una categoría, por sus palabras: «Pizzería artesanal» cae en el
 * rubro que tenga la palabra «pizz». Gana el primero de la lista que coincida.
 * Sin rubros configurados, o si ninguno coincide: `null`.
 */
export function rubroDe(cfg: ConfigProspectos, categoria: string | null | undefined): string | null {
  const c = normalizar(categoria);
  if (!c) return null;
  return cfg.rubros.find((r) => r.palabras.some((p) => c.includes(p)))?.id ?? null;
}

export const etiquetaRubro = (cfg: ConfigProspectos, id: string | null) =>
  id ? (cfg.rubros.find((r) => r.id === id)?.etiqueta ?? id) : 'Sin rubro';

/* ----------------------------------------------------------------- enlaces */

/**
 * Lo escrito en «Enlace del chat» → un enlace. Un número suelto se vuelve
 * wa.me (con el indicativo del país si no lo trae); un enlace o un texto con
 * letras se queda como está.
 */
export function enlaceDeChat(valor: string, indicativo: string): string {
  const v = valor.trim();
  const digitos = v.replace(/\D/g, '');
  if (!v || /^https?:\/\//i.test(v) || /[a-z]/i.test(v) || digitos.length < 7) return v;
  const completo = digitos.length <= 10 && !digitos.startsWith(indicativo) ? indicativo + digitos : digitos;
  return `https://wa.me/${completo}`;
}

/** «@usuario» o «usuario» → el perfil de la red. Un enlace o un número se quedan. */
export function enlaceDePerfil(valor: string, base: string): string {
  const v = valor.trim();
  if (!v || !/^@?[\w.]+$/.test(v) || /^\d+$/.test(v)) return v;
  return base + v.replace(/^@/, '');
}

/** Solo http(s): lo demás no se pinta como enlace (un `javascript:` no pasa). */
export const esEnlace = (u: string | null | undefined): u is string => !!u && /^https?:\/\//i.test(u.trim());

/* ------------------------------------------------------------------ fechas */

/** Hoy en la zona del sitio, YYYY-MM-DD. */
export function hoyEn(zona: string, ahora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}

/** La hora del sitio como «2026-12-10T09:30», `minutos` atrás. Así se guarda una llamada agendada. */
export function selloEn(zona: string, minutosAtras = 0, ahora = new Date()): string {
  const d = new Date(ahora.getTime() - minutosAtras * 60_000);
  return d.toLocaleString('sv-SE', { timeZone: zona, hour12: false }).replace(' ', 'T').slice(0, 16);
}

export function masDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Sumar días hábiles (sin sábados ni domingos; los festivos no se conocen). */
export function masDiasHabiles(iso: string, n: number): string {
  let d = iso;
  while (n > 0) {
    d = masDias(d, 1);
    const dia = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (dia !== 0 && dia !== 6) n--;
  }
  return d;
}

export function fechaValida(f: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return false;
  const d = new Date(`${f}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === f;
}

/** «2026-12-14T10:00» (ya en la hora del sitio) → «14 dic, 10:00», tal como está escrito. */
export function cuandoLlamada(sello: string, locale: string): string {
  const d = new Date(`${sello}:00Z`);
  if (Number.isNaN(d.getTime())) return sello;
  return d.toLocaleString(locale, { timeZone: 'UTC', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

/* --------------------------------------------------------------- campañas */

/** «Centro histórico» y diciembre de 2026 → «centro-historico-2026-12». */
export function idDeCampana(nombre: string, hoy: string): string {
  const base = normalizar(nombre).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return base ? `${base}-${hoy.slice(0, 7)}` : '';
}

export const FORMA_CAMPANA = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/* --------------------------------------------------------------- llamadas */

export const ASISTIO = { si: 'Sí', no: 'No se presentó', reprogramo: 'Reprogramó' } as const;
export const TEMPERATURA = { caliente: 'Caliente', tibio: 'Tibio', frio: 'Frío' } as const;
export const RESULTADO = { sigue: 'Sigue', lo_piensa: 'Lo piensa', no_encaja: 'No encaja' } as const;
export const EVENTOS = {
  mensaje: 'Mensaje enviado',
  respuesta: 'Respuesta',
  visita: 'Visita',
  reunion: 'Llamada',
  nota: 'Nota',
  etapa: 'Cambio de etapa',
} as const;
export type TipoEvento = keyof typeof EVENTOS;

export interface DatosLlamada {
  estado: 'agendada' | 'realizada' | 'no_asistio' | 'reprogramada';
  fecha?: string;
  medio?: string;
  asistio?: keyof typeof ASISTIO;
  temperatura?: keyof typeof TEMPERATURA | null;
  resultado?: keyof typeof RESULTADO | null;
  oferta?: string | null;
  [k: string]: unknown;
}

/** La última llamada con datos (agendada o registrada); los eventos vienen lo más nuevo primero. */
export function ultimaLlamada<E extends { tipo: string; datos: string | null }>(eventos: E[]): { evento: E; datos: DatosLlamada } | null {
  for (const e of eventos) {
    if (e.tipo !== 'reunion' || !e.datos) continue;
    try {
      return { evento: e, datos: JSON.parse(e.datos) as DatosLlamada };
    } catch {
      /* un JSON roto no tumba la ficha */
    }
  }
  return null;
}

/* -------------------------------------------------------------------- CSV */

export function celdaCsv(v: unknown): string {
  const t = v === null || v === undefined ? '' : String(v);
  /* Una celda que empieza por = + - @ la abre Excel como fórmula: se antepone un apóstrofo. */
  const seguro = /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
  return /[",\n\r;]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
}

/* --------------------------------------------------------------- recursos */

/**
 * El Markdown de un recurso → HTML saneado. Es el de `markdownASanado` del
 * núcleo y además entiende dos cosas que los guiones de
 * campaña usan mucho: las tablas con `|` y los bloques ``` de código. Las dos
 * salen como `<pre>` con su texto escapado: el saneador no admite tablas.
 * Todo, al final, por el saneador.
 */
export function markdownDeRecurso(md: string): string {
  const lineas = String(md ?? '').replace(/\r\n?/g, '\n').split('\n');
  const partes: string[] = [];
  let normal: string[] = [];
  const vaciar = () => {
    if (normal.length) partes.push(markdownASanado(normal.join('\n')));
    normal = [];
  };
  for (let i = 0; i < lineas.length; ) {
    const l = lineas[i]!;
    if (/^\s*```/.test(l)) {
      vaciar();
      const codigo: string[] = [];
      i++;
      while (i < lineas.length && !/^\s*```/.test(lineas[i]!)) codigo.push(lineas[i++]!);
      i++;
      partes.push(`<pre><code>${escapar(codigo.join('\n'))}</code></pre>`);
      continue;
    }
    if (/^\s*\|/.test(l)) {
      vaciar();
      const filas: string[] = [];
      while (i < lineas.length && /^\s*\|/.test(lineas[i]!)) filas.push(lineas[i++]!.trim());
      partes.push(`<pre>${escapar(filas.filter((f) => !/^\|[\s|:-]+\|?$/.test(f)).join('\n'))}</pre>`);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) {
      vaciar();
      i++;
      continue;
    }
    /* `# Título` (h1) no lo admite el saneador: baja a h2. */
    normal.push(l.replace(/^#\s+/, '## '));
    i++;
  }
  vaciar();
  return sanearHtml(partes.join('\n'));
}
