/**
 * leer.ts — lo que la prospección lee. Todo es del panel: no hay páginas
 * públicas de prospectos.
 */

import type { BaseLectura } from '../nucleo/entorno';
import { etapasCerradas, sqlOrdenNivel, sqlNivel, type ConfigProspectos } from './modelo';

export interface FilaProspecto {
  id: number;
  campana: string;
  codigo: string;
  negocio: string;
  categoria: string | null;
  rubro: string | null;
  barrio: string | null;
  direccion: string | null;
  dir_fuente: string | null;
  distancia_km: number | null;
  nivel_investigacion: number | null;
  nivel: number | null;
  puntaje: number | null;
  puesto: number | null;
  estado_redes: string | null;
  canal: string | null;
  enlace: string | null;
  respaldo: string | null;
  instagram: string | null;
  facebook: string | null;
  tiktok: string | null;
  web: string | null;
  telefono: string | null;
  correo: string | null;
  correo_fuente: string | null;
  gancho: string | null;
  mensaje: string | null;
  nota: string | null;
  investigacion: string;
  etapa: string;
  proxima_accion: string | null;
  proxima_fecha: string | null;
  lat: number | null;
  lng: number | null;
  geo: string | null;
  mensaje_editado: number;
  contacto_editado: number;
  notas_editadas: number;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface Evento {
  id: number;
  prospecto_id: number;
  created_at: string;
  tipo: string;
  texto: string;
  datos: string | null;
}

export interface Campana {
  id: string;
  nombre: string;
  lugar: string | null;
  origen_lat: number | null;
  origen_lng: number | null;
  /** Para el cerrojo al editarla o borrarla. */
  version: number;
  /** 1 = editada a mano: recargar su JSON no pisa nombre, lugar ni punto de partida. */
  editada: number;
  prospectos: number;
}

/**
 * Una «lista»: los prospectos de una campaña con un rubro (o sin él). El rubro
 * '' es «sin rubro, ya revisado»: ninguna palabra de la config coincidió.
 */
export interface Lista {
  campana: string;
  rubro: string | null;
  n: number;
}

export async function leerListas(db: BaseLectura): Promise<Lista[]> {
  return (await db.prepare("SELECT campana, NULLIF(rubro, '') AS rubro, COUNT(*) AS n FROM prospectos GROUP BY campana, NULLIF(rubro, '')").all<Lista>()).results;
}

export async function leerCampanas(db: BaseLectura): Promise<Campana[]> {
  return (
    await db
      .prepare(
        `SELECT c.id, c.nombre, c.lugar, c.origen_lat, c.origen_lng, c.version, c.editada, (SELECT COUNT(*) FROM prospectos p WHERE p.campana = c.id) AS prospectos
           FROM campanas c ORDER BY c.created_at DESC, c.id DESC`,
      )
      .all<Campana>()
  ).results;
}

export interface FiltrosLista {
  campana: string;
  /** '' = todos los rubros. */
  rubro: string;
  nivel: number | null;
  etapa: string;
  /** Solo los que tienen el próximo paso para hoy o antes. */
  hoy: boolean;
  texto: string;
}

export type FilaLista = Pick<
  FilaProspecto,
  'id' | 'codigo' | 'puesto' | 'nivel' | 'nivel_investigacion' | 'negocio' | 'categoria' | 'rubro' | 'barrio' | 'canal' | 'enlace' | 'etapa' | 'proxima_accion' | 'proxima_fecha'
>;

/** El ámbito (campaña y rubro) en SQL, con sus valores. */
function ambito(f: Pick<FiltrosLista, 'campana' | 'rubro'>): { where: string[]; valores: unknown[] } {
  /* Campaña '' = todas (la vista «para hoy» que abre el aviso de la portada). */
  const where = ["(?1 = '' OR campana = ?1)"];
  const valores: unknown[] = [f.campana];
  if (f.rubro === '-') where.push("(rubro IS NULL OR rubro = '')");
  else if (f.rubro) {
    valores.push(f.rubro);
    where.push(`rubro = ?${valores.length}`);
  }
  return { where, valores };
}

/** El filtro de «para hoy»: con fecha de hoy o antes, y sin cerrar. Las etapas vienen de la config. */
function paraHoy(cfg: ConfigProspectos, valores: unknown[], hoy: string): string {
  valores.push(hoy);
  const n = valores.length;
  const cerradas = etapasCerradas(cfg).map((e) => {
    valores.push(e);
    return `?${valores.length}`;
  });
  return `proxima_fecha IS NOT NULL AND proxima_fecha <= ?${n} AND etapa NOT IN (${cerradas.join(', ')})`;
}

export async function listaProspectos(db: BaseLectura, cfg: ConfigProspectos, f: FiltrosLista, hoy: string): Promise<FilaLista[]> {
  const { where, valores } = ambito(f);
  if (f.nivel !== null) where.push(`${sqlNivel(cfg)} = ${Number(f.nivel)}`);
  if (f.etapa) {
    valores.push(f.etapa);
    where.push(`etapa = ?${valores.length}`);
  }
  if (f.hoy) where.push(paraHoy(cfg, valores, hoy));
  if (f.texto) {
    /* % y _ se buscan tal cual, no como comodines. */
    valores.push(`%${f.texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const n = valores.length;
    where.push(`(negocio LIKE ?${n} ESCAPE '\\' OR barrio LIKE ?${n} ESCAPE '\\' OR categoria LIKE ?${n} ESCAPE '\\' OR codigo LIKE ?${n} ESCAPE '\\' OR canal LIKE ?${n} ESCAPE '\\' OR proxima_accion LIKE ?${n} ESCAPE '\\')`);
  }
  return (
    await db
      .prepare(
        `SELECT id, codigo, puesto, nivel, nivel_investigacion, negocio, categoria, rubro, barrio, canal, enlace, etapa, proxima_accion, proxima_fecha
           FROM prospectos WHERE ${where.join(' AND ')} ORDER BY ${sqlOrdenNivel(cfg)}, puesto IS NULL, puesto, id LIMIT 300`,
      )
      .bind(...valores)
      .all<FilaLista>()
  ).results;
}

/** Cuántos hay en cada etapa y cuántos son para hoy, en el ámbito de la lista. */
export async function cuentasDeLista(
  db: BaseLectura,
  cfg: ConfigProspectos,
  f: Pick<FiltrosLista, 'campana' | 'rubro'>,
  hoy: string,
): Promise<{ porEtapa: Record<string, number>; hoy: number }> {
  const a = ambito(f);
  const etapas = await db
    .prepare(`SELECT etapa, COUNT(*) AS n FROM prospectos WHERE ${a.where.join(' AND ')} GROUP BY etapa`)
    .bind(...a.valores)
    .all<{ etapa: string; n: number }>();
  const b = ambito(f);
  const cond = paraHoy(cfg, b.valores, hoy);
  const h = await db
    .prepare(`SELECT COUNT(*) AS n FROM prospectos WHERE ${b.where.join(' AND ')} AND ${cond}`)
    .bind(...b.valores)
    .first<{ n: number }>();
  return { porEtapa: Object.fromEntries(etapas.results.map((e) => [e.etapa, e.n])), hoy: h?.n ?? 0 };
}

export async function prospectoPorId(db: BaseLectura, id: number): Promise<FilaProspecto | null> {
  return db.prepare('SELECT * FROM prospectos WHERE id = ?1').bind(id).first<FilaProspecto>();
}

export async function eventosDe(db: BaseLectura, id: number): Promise<Evento[]> {
  return (
    await db.prepare('SELECT * FROM prospecto_eventos WHERE prospecto_id = ?1 ORDER BY created_at DESC, id DESC').bind(id).all<Evento>()
  ).results;
}

export async function campanaPorId(db: BaseLectura, id: string): Promise<Campana | null> {
  return db
    .prepare(
      `SELECT c.id, c.nombre, c.lugar, c.origen_lat, c.origen_lng, c.version, c.editada, (SELECT COUNT(*) FROM prospectos p WHERE p.campana = c.id) AS prospectos
         FROM campanas c WHERE c.id = ?1`,
    )
    .bind(id)
    .first<Campana>();
}

/** El centro de los ubicados de una campaña: dónde abre el mapa de un prospecto sin punto. */
export async function centroDeCampana(db: BaseLectura, campana: string): Promise<[number, number] | null> {
  const c = await db
    .prepare('SELECT AVG(lat) AS lat, AVG(lng) AS lng FROM prospectos WHERE campana = ?1 AND lat IS NOT NULL')
    .bind(campana)
    .first<{ lat: number | null; lng: number | null }>();
  return c && c.lat !== null && c.lng !== null ? [c.lat, c.lng] : null;
}

export type FilaMapa = Pick<
  FilaProspecto,
  | 'id'
  | 'codigo'
  | 'puesto'
  | 'nivel'
  | 'nivel_investigacion'
  | 'negocio'
  | 'categoria'
  | 'barrio'
  | 'direccion'
  | 'canal'
  | 'enlace'
  | 'etapa'
  | 'proxima_accion'
  | 'proxima_fecha'
  | 'lat'
  | 'lng'
  | 'geo'
>;

export async function prospectosDelMapa(db: BaseLectura, f: Pick<FiltrosLista, 'campana' | 'rubro'>): Promise<FilaMapa[]> {
  const a = ambito(f);
  return (
    await db
      .prepare(
        `SELECT id, codigo, puesto, nivel, nivel_investigacion, negocio, categoria, barrio, direccion, canal, enlace, etapa,
                proxima_accion, proxima_fecha, lat, lng, geo
           FROM prospectos WHERE ${a.where.join(' AND ')} ORDER BY puesto IS NULL, puesto, id`,
      )
      .bind(...a.valores)
      .all<FilaMapa>()
  ).results;
}

/* --------------------------------------------------------------- recursos */

export interface Recurso {
  slug: string;
  campana: string | null;
  titulo: string;
  cuerpo: string;
  version: number;
  updated_at: string;
}

export async function leerRecursos(db: BaseLectura): Promise<Array<Omit<Recurso, 'cuerpo'>>> {
  return (
    await db
      .prepare('SELECT slug, campana, titulo, version, updated_at FROM recursos ORDER BY campana IS NULL, campana DESC, titulo COLLATE NOCASE')
      .all<Omit<Recurso, 'cuerpo'>>()
  ).results;
}

export async function recursoPorSlug(db: BaseLectura, slug: string): Promise<Recurso | null> {
  return db.prepare('SELECT slug, campana, titulo, cuerpo, version, updated_at FROM recursos WHERE slug = ?1').bind(slug).first<Recurso>();
}

/* ----------------------------------------------------------------- embudo */

export interface FilaEmbudo {
  id: number;
  campana: string;
  codigo: string;
  negocio: string;
  rubro: string | null;
  etapa: string;
  nivel: number | null;
  nivel_investigacion: number | null;
  proxima_accion: string | null;
  proxima_fecha: string | null;
  created_at: string;
}

/** Una fila por prospecto, y las llamadas con datos en orden: para el CSV del embudo. */
export async function datosDelEmbudo(db: BaseLectura): Promise<{ prospectos: FilaEmbudo[]; llamadas: Array<{ prospecto_id: number; datos: string }> }> {
  const [p, l] = await Promise.all([
    db
      .prepare(
        `SELECT id, campana, codigo, negocio, rubro, etapa, nivel, nivel_investigacion, proxima_accion, proxima_fecha, created_at
           FROM prospectos ORDER BY campana, puesto IS NULL, puesto, id`,
      )
      .all<FilaEmbudo>(),
    db.prepare("SELECT prospecto_id, datos FROM prospecto_eventos WHERE tipo = 'reunion' AND datos IS NOT NULL ORDER BY id").all<{ prospecto_id: number; datos: string }>(),
  ]);
  return { prospectos: p.results, llamadas: l.results };
}

/** Los prospectos sin rubro, para dárselo por su categoría (cargas nuevas, altas a mano). */
export async function sinRubro(db: BaseLectura, limite = 1000): Promise<Array<{ id: number; categoria: string | null }>> {
  return (await db.prepare('SELECT id, categoria FROM prospectos WHERE rubro IS NULL LIMIT ?1').bind(limite).all<{ id: number; categoria: string | null }>()).results;
}
