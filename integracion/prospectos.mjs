/**
 * prospectos.mjs — las opciones del módulo de prospectos, comprobadas al
 * arrancar. Aparte de config.mjs porque son muchas: etapas, canales, rubros,
 * ofertas y mapa son configuración, con valores neutros por defecto.
 *
 *   prospectos: {
 *     etapas: [{ id: 'por_contactar', etiqueta: 'Por contactar', tipo: 'inicio' }, …],
 *     niveles: [{ id: 1, etiqueta: 'Nivel 1', color: '#2a9d8f' }, …, { id: 9, etiqueta: 'Descartado', descarta: true }],
 *     nivelNuevo: 2,
 *     canales: ['WhatsApp', 'Instagram', 'Correo', 'Llamada', 'Visita'],
 *     rubros: [{ id: 'comida', etiqueta: 'Restaurantes', palabras: ['restaurante', 'pizza'] }],
 *     llamada: { medios: [{ id: 'videollamada', etiqueta: 'Videollamada' }], ofertas: [{ id: 'web', nombre: 'Página web', precio: 1200000 }], siguientePaso: 'Enviar la propuesta' },
 *     plazos: { seguimiento: 3, trasLlamada: 2, loPiensa: 3, reagendar: 1 },
 *     mapa: { centro: [4.711, -74.0721], zoom: 13, pais: 'co', ciudad: 'Bogotá' } | false,
 *     indicativo: '57',
 *     textos: { nivel: 'Nivel', oferta: 'Oferta candidata' },
 *   }
 */

/** Los papeles que una etapa puede cumplir en el flujo. Los obligatorios, una vez cada uno. */
export const TIPOS_ETAPA = ['inicio', 'contactado', 'respondio', 'reunion', 'propuesta', 'ganado', 'descartado'];
const OBLIGATORIOS = ['inicio', 'contactado', 'reunion', 'ganado', 'descartado'];

export const ETAPAS_POR_DEFECTO = [
  { id: 'por_contactar', etiqueta: 'Por contactar', tipo: 'inicio' },
  { id: 'contactado', etiqueta: 'Contactado', tipo: 'contactado' },
  { id: 'respondio', etiqueta: 'Respondió', tipo: 'respondio' },
  { id: 'reunion', etiqueta: 'Reunión', tipo: 'reunion' },
  { id: 'propuesta', etiqueta: 'Propuesta', tipo: 'propuesta' },
  { id: 'cliente', etiqueta: 'Cliente', tipo: 'ganado' },
  { id: 'descartado', etiqueta: 'Descartado', tipo: 'descartado' },
];

export const NIVELES_POR_DEFECTO = [
  { id: 1, etiqueta: 'Nivel 1', color: '#2a9d8f' },
  { id: 2, etiqueta: 'Nivel 2', color: '#e9c46a' },
  { id: 3, etiqueta: 'Nivel 3', color: '#8d99ae' },
  { id: 9, etiqueta: 'Descartado', color: '#3d3d45', descarta: true },
];

export const CANALES_POR_DEFECTO = ['WhatsApp', 'Instagram', 'Facebook', 'Correo', 'Llamada', 'Visita'];

export const MEDIOS_POR_DEFECTO = [
  { id: 'videollamada', etiqueta: 'Videollamada' },
  { id: 'llamada', etiqueta: 'Llamada' },
  { id: 'visita', etiqueta: 'Visita' },
];

const ID = /^[a-z][a-z0-9_-]{0,39}$/;
const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * @param {any} c  lo que el sitio escribió en `prospectos`
 * @param {new (m: string) => Error} ErrorDeConfig
 */
export function leerProspectos(c, ErrorDeConfig) {
  const fallar = (m) => {
    throw new ErrorDeConfig(`\`prospectos.${m}`);
  };

  /* Una opción mal escrita no se ignora en silencio. */
  const CLAVES = ['etapas', 'niveles', 'nivelNuevo', 'canales', 'rubros', 'llamada', 'plazos', 'mapa', 'indicativo', 'textos'];
  for (const k of Object.keys(c)) if (!CLAVES.includes(k)) fallar(`${k}\` no existe. Las opciones son: ${CLAVES.join(', ')}.`);

  /* ------------------------------------------------------------- etapas */
  const etapas = (c.etapas ?? ETAPAS_POR_DEFECTO).map((e) => {
    if (!ID.test(e?.id ?? '')) fallar('etapas`: cada una es { id, etiqueta, tipo? } con id en minúsculas («por_contactar»).');
    if (e.tipo !== undefined && !TIPOS_ETAPA.includes(e.tipo)) fallar(`etapas\`: tipo «${e.tipo}» no existe. Son: ${TIPOS_ETAPA.join(', ')}.`);
    return { id: e.id, etiqueta: String(e.etiqueta ?? e.id), tipo: e.tipo ?? null };
  });
  if (new Set(etapas.map((e) => e.id)).size !== etapas.length) fallar('etapas` tiene ids repetidos.');
  for (const t of TIPOS_ETAPA) {
    const n = etapas.filter((e) => e.tipo === t).length;
    if (n > 1) fallar(`etapas\`: el tipo «${t}» va en una sola etapa.`);
    if (!n && OBLIGATORIOS.includes(t)) fallar(`etapas\`: falta la etapa de tipo «${t}». Las obligatorias son ${OBLIGATORIOS.join(', ')}.`);
  }
  const posReunion = etapas.findIndex((e) => e.tipo === 'reunion');
  if (etapas.findIndex((e) => e.tipo === 'inicio') > posReunion || etapas.findIndex((e) => e.tipo === 'contactado') > posReunion) {
    fallar('etapas`: «inicio» y «contactado» van antes que «reunion» (el orden de la lista es el del embudo).');
  }

  /* -------------------------------------------------------- niveles */
  const niveles = (c.niveles ?? NIVELES_POR_DEFECTO).map((p) => {
    if (!Number.isInteger(p?.id) || p.id < 0 || p.id > 99) fallar('niveles`: cada uno es { id: 0–99, etiqueta, color?, descarta? }.');
    if (p.color !== undefined && !HEX.test(p.color)) fallar(`niveles\`: el color de «${p.etiqueta ?? p.id}» tiene que ser hex («#2a9d8f»).`);
    return { id: p.id, etiqueta: String(p.etiqueta ?? p.id), color: p.color ?? null, descarta: !!p.descarta };
  });
  if (!niveles.length) fallar('niveles` no puede estar vacía: hace falta al menos un nivel.');
  if (new Set(niveles.map((p) => p.id)).size !== niveles.length) fallar('niveles` tiene ids repetidos.');
  if (niveles.filter((p) => p.descarta).length > 1) fallar('niveles`: solo uno puede ser `descarta`.');
  const utiles = niveles.filter((p) => !p.descarta);
  if (!utiles.length) fallar('niveles`: hace falta al menos uno que no descarte.');
  const nivelNuevo = c.nivelNuevo ?? utiles[Math.min(1, utiles.length - 1)].id;
  if (!niveles.some((p) => p.id === nivelNuevo)) fallar(`nivelNuevo\` (${nivelNuevo}) no está en \`niveles\`.`);

  /* ------------------------------------------------------ canales, rubros */
  const canales = (c.canales ?? CANALES_POR_DEFECTO).map((k) => String(k).trim()).filter(Boolean);
  if (!canales.length) fallar('canales` no puede estar vacía.');

  const rubros = (c.rubros ?? []).map((r) => {
    if (!ID.test(r?.id ?? '')) fallar('rubros`: cada uno es { id, etiqueta, palabras? } con id en minúsculas.');
    return { id: r.id, etiqueta: String(r.etiqueta ?? r.id), palabras: (r.palabras ?? []).map((p) => normalizar(String(p))).filter(Boolean) };
  });
  if (new Set(rubros.map((r) => r.id)).size !== rubros.length) fallar('rubros` tiene ids repetidos.');

  /* ------------------------------------------------------------ llamada */
  const l = c.llamada ?? {};
  const medios = (l.medios ?? MEDIOS_POR_DEFECTO).map((m) => {
    if (!ID.test(m?.id ?? '')) fallar('llamada.medios`: cada uno es { id, etiqueta }.');
    return { id: m.id, etiqueta: String(m.etiqueta ?? m.id) };
  });
  if (!medios.length) fallar('llamada.medios` no puede estar vacía.');
  const ofertas = (l.ofertas ?? []).map((o) => {
    if (!ID.test(String(o?.id ?? ''))) fallar('llamada.ofertas`: cada una es { id, nombre, precio? } con id en minúsculas.');
    const precio = o.precio === undefined || o.precio === null ? null : Number(o.precio);
    if (precio !== null && (!Number.isFinite(precio) || precio < 0)) fallar(`llamada.ofertas\`: el precio de «${o.nombre ?? o.id}» es un número.`);
    return { id: String(o.id), nombre: String(o.nombre ?? o.id), precio };
  });
  const siguientePaso = String(l.siguientePaso ?? 'Enviar la propuesta').trim().slice(0, 120);

  /* ------------------------------------------------------------- plazos */
  const pl = c.plazos ?? {};
  const plazo = (k, d) => {
    const v = pl[k] ?? d;
    if (!Number.isInteger(v) || v < 0 || v > 60) fallar(`plazos.${k}\` son días, de 0 a 60.`);
    return v;
  };
  const plazos = { seguimiento: plazo('seguimiento', 3), trasLlamada: plazo('trasLlamada', 2), loPiensa: plazo('loPiensa', 3), reagendar: plazo('reagendar', 1) };

  /* --------------------------------------------------------------- mapa */
  let mapa = null;
  if (c.mapa !== false) {
    const m = c.mapa ?? {};
    const centro = m.centro ?? [4.711, -74.0721];
    if (!Array.isArray(centro) || centro.length !== 2 || Math.abs(centro[0]) > 90 || Math.abs(centro[1]) > 180) {
      fallar('mapa.centro` es [lat, lng], por ejemplo [4.711, -74.0721].');
    }
    const zoom = m.zoom ?? 13;
    if (!Number.isInteger(zoom) || zoom < 2 || zoom > 19) fallar('mapa.zoom` va de 2 a 19.');
    const pais = m.pais === undefined ? 'co' : m.pais;
    if (pais !== null && !/^[a-z]{2}(,[a-z]{2})*$/.test(pais)) fallar('mapa.pais` es el código ISO del país en minúsculas («co»), o null.');
    mapa = { centro: [Number(centro[0]), Number(centro[1])], zoom, pais, ciudad: m.ciudad === undefined ? 'Bogotá' : m.ciudad ? String(m.ciudad) : null };
  }

  /* ---------------------------------------------------------- lo demás */
  const indicativo = String(c.indicativo ?? '57').replace(/\D/g, '');
  if (!indicativo || indicativo.length > 4) fallar('indicativo` es el indicativo del país, sin «+» («57»).');
  const t = c.textos ?? {};
  const textos = { nivel: String(t.nivel ?? 'Nivel'), oferta: String(t.oferta ?? 'Oferta candidata') };

  return { etapas, niveles, nivelNuevo, canales, rubros, llamada: { medios, ofertas, siguientePaso }, plazos, mapa, indicativo, textos };
}

/** Sin tildes ni mayúsculas: para comparar palabras de un rubro con una categoría. */
export function normalizar(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}
