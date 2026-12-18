/**
 * plan.mjs — una campaña en JSON → el SQL que la carga en D1.
 *
 * JavaScript puro (con tipos en JSDoc): lo usa el comando `cargar-prospectos`,
 * que corre en Node, y las pruebas. El formato está documentado en
 * docs/campanas.md.
 *
 * RECARGAR NO PISA LO DEL PANEL
 * ---------------------------------------------------------------------------
 * Cargar la misma campaña otra vez refresca la investigación de cada
 * prospecto (por `campana` + `codigo`) y nunca toca lo que se trabajó en el
 * panel: la etapa, el próximo paso, el historial, el nivel elegido a mano, el
 * punto marcado a mano en el mapa y lo editado a mano (el primer mensaje, el
 * contacto, las notas).
 */

/** @typedef {{ lat: number, lng: number }} Punto */

export const FORMATO = 1;

/** Los campos de texto o número que trae cada prospecto, tal cual van a su columna. */
const CAMPOS = [
  'negocio',
  'categoria',
  'rubro',
  'barrio',
  'direccion',
  'dir_fuente',
  'distancia_km',
  'nivel_investigacion',
  'puntaje',
  'puesto',
  'estado_redes',
  'canal',
  'enlace',
  'respaldo',
  'instagram',
  'facebook',
  'tiktok',
  'web',
  'telefono',
  'correo',
  'correo_fuente',
  'gancho',
  'mensaje',
  'nota',
];

/** Qué marca de «editado a mano» protege cada campo al recargar. */
const A_MANO = {
  mensaje: 'mensaje_editado',
  canal: 'contacto_editado',
  enlace: 'contacto_editado',
  respaldo: 'contacto_editado',
  direccion: 'contacto_editado',
  dir_fuente: 'contacto_editado',
  barrio: 'contacto_editado',
  instagram: 'contacto_editado',
  facebook: 'contacto_editado',
  tiktok: 'contacto_editado',
  web: 'contacto_editado',
  telefono: 'contacto_editado',
  correo: 'contacto_editado',
  correo_fuente: 'contacto_editado',
  gancho: 'notas_editadas',
  nota: 'notas_editadas',
};

const NUMEROS = new Set(['distancia_km', 'nivel_investigacion', 'puntaje', 'puesto']);
const FORMA_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FORMA_CODIGO = /^[A-Za-z0-9_-]{1,40}$/;
const FORMA_ETAPA = /^[a-z][a-z0-9_-]{0,39}$/;

/** Un literal SQL. Los textos con comilla simple doblada; null y '' → NULL. */
export function literal(v) {
  if (v === null || v === undefined || v === '') return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

const numero = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/**
 * Comprueba el JSON y lo deja en su forma normal. Lanza con un mensaje que
 * dice qué prospecto (por posición y código) está mal.
 * @param {any} j
 */
export function leerCampana(j) {
  if (!j || typeof j !== 'object') throw new Error('El fichero no es un objeto JSON.');
  if (j.formato !== undefined && j.formato !== FORMATO) throw new Error(`Formato ${j.formato} desconocido: este panel lee el formato ${FORMATO}.`);
  const c = typeof j.campana === 'string' ? { id: j.campana } : (j.campana ?? {});
  if (!FORMA_ID.test(c.id ?? '')) throw new Error('`campana.id` es un slug en minúsculas con guiones: «centro-2026-12».');
  const origen = c.origen ?? null;
  if (origen !== null && !(Math.abs(Number(origen.lat)) <= 90 && Math.abs(Number(origen.lng ?? origen.lon)) <= 180)) {
    throw new Error('`campana.origen` es { lat, lng }.');
  }
  const campana = {
    id: c.id,
    nombre: String(c.nombre ?? c.id),
    lugar: c.lugar ?? origen?.lugar ?? null,
    origen: origen ? { lat: Number(origen.lat), lng: Number(origen.lng ?? origen.lon) } : null,
  };

  if (!Array.isArray(j.prospectos)) throw new Error('Falta `prospectos`: una lista (puede ir vacía).');
  const vistos = new Set();
  const prospectos = j.prospectos.map((p, i) => {
    const donde = `prospecto ${i + 1}${p?.codigo ? ` (${p.codigo})` : ''}`;
    const codigo = String(p?.codigo ?? p?.code ?? '');
    if (!FORMA_CODIGO.test(codigo)) throw new Error(`${donde}: falta \`codigo\` (letras, números, guion; «P001»).`);
    if (vistos.has(codigo)) throw new Error(`${donde}: el código ${codigo} está repetido en la campaña.`);
    vistos.add(codigo);
    if (!String(p.negocio ?? '').trim()) throw new Error(`${donde}: falta \`negocio\`.`);
    /* `nivel` es el nombre documentado; `bola` y una `prioridad` numérica se aceptan por compatibilidad. */
    const nivel = p.nivel ?? p.bola ?? (Number.isInteger(p.prioridad) ? p.prioridad : null);
    if (nivel !== null && nivel !== undefined && !(Number.isInteger(Number(nivel)) && Number(nivel) >= 0 && Number(nivel) <= 99)) {
      throw new Error(`${donde}: \`nivel\` es un número entero de 0 a 99 (uno de los ids de \`prospectos.niveles\`).`);
    }
    const lat = numero(p.lat);
    const lng = numero(p.lng ?? p.lon);
    if ((lat === null) !== (lng === null) || (lat !== null && !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180))) {
      throw new Error(`${donde}: \`lat\` y \`lng\` van juntos y son coordenadas válidas.`);
    }
    for (const k of ['distancia_km', 'puntaje', 'puesto']) {
      if (p[k] !== undefined && p[k] !== null && p[k] !== '' && !Number.isFinite(Number(p[k]))) throw new Error(`${donde}: \`${k}\` es un número.`);
    }
    const fila = { codigo, nivel_investigacion: nivel === null || nivel === undefined ? null : Number(nivel) };
    for (const k of CAMPOS) {
      if (k === 'nivel_investigacion') continue;
      const v = p[k];
      fila[k] = v === undefined || v === null || v === '' ? null : NUMEROS.has(k) ? Number(v) : String(v).trim();
    }
    return {
      ...fila,
      lat,
      lng,
      geo: lat === null ? null : String(p.geo ?? 'exacta'),
      descartar: !!p.descartar,
      investigacion: p.investigacion && typeof p.investigacion === 'object' ? p.investigacion : {},
    };
  });

  const recursos = (j.recursos ?? []).map((r, i) => {
    if (!FORMA_ID.test(r?.slug ?? '')) throw new Error(`recurso ${i + 1}: \`slug\` en minúsculas con guiones («guion-de-llamada»).`);
    if (!String(r.titulo ?? '').trim()) throw new Error(`recurso ${i + 1} (${r.slug}): falta \`titulo\`.`);
    if (r.cuerpo === undefined && !r.archivo) throw new Error(`recurso ${i + 1} (${r.slug}): lleva \`cuerpo\` (Markdown) o \`archivo\` (ruta a un .md, relativa al JSON).`);
    return { slug: r.slug, titulo: String(r.titulo), cuerpo: r.cuerpo === undefined ? null : String(r.cuerpo), archivo: r.archivo ?? null, campana: r.general ? null : campana.id };
  });

  return { campana, prospectos, recursos };
}

/**
 * El SQL de la campaña ya leída. `etapaInicial` y `etapaDescartado` son los
 * ids de las etapas de tipo «inicio» y «descartado» del sitio (por defecto,
 * los de la config por defecto). `leerArchivo(ruta)` da el texto de un recurso.
 *
 * @param {ReturnType<typeof leerCampana>} datos
 * @param {{ etapaInicial?: string, etapaDescartado?: string, leerArchivo?: (ruta: string) => string, fecha?: string }} [o]
 */
export function sqlDeCampana(datos, o = {}) {
  const inicial = o.etapaInicial ?? 'por_contactar';
  const descartado = o.etapaDescartado ?? 'descartado';
  for (const e of [inicial, descartado]) if (!FORMA_ETAPA.test(e)) throw new Error(`Etapa no válida: «${e}».`);
  const { campana: c, prospectos, recursos } = datos;
  const s = [
    `-- Campaña ${c.id} generada por cargar-prospectos${o.fecha ? ` el ${o.fecha}` : ''}.`,
    `-- ${prospectos.length} prospecto(s) y ${recursos.length} recurso(s). Revísalo antes de aplicarlo.`,
    `INSERT INTO campanas (id, nombre, lugar, origen_lat, origen_lng) VALUES (${[c.id, c.nombre, c.lugar, c.origen?.lat, c.origen?.lng].map(literal).join(', ')})\n` +
      /* Lo editado a mano en el panel (`editada = 1`) gana a la investigación. */
      `  ON CONFLICT(id) DO UPDATE SET ${['nombre', 'lugar'].map((k) => `${k} = CASE WHEN editada = 1 THEN ${k} ELSE excluded.${k} END`).join(', ')}, origen_lat = excluded.origen_lat, origen_lng = excluded.origen_lng, ` +
      "updated_at = datetime('now');",
  ];
  const conservar = (k) => (A_MANO[k] ? `${k} = CASE WHEN ${A_MANO[k]} = 1 THEN ${k} ELSE excluded.${k} END` : `${k} = excluded.${k}`);
  /* El punto marcado a mano en el mapa gana a la investigación. */
  const geo = ['lat', 'lng', 'geo'].map((k) => `${k} = CASE WHEN geo = 'manual' THEN ${k} ELSE excluded.${k} END`);
  for (const p of prospectos) {
    const columnas = ['campana', 'codigo', ...CAMPOS, 'lat', 'lng', 'geo', 'investigacion', 'etapa'];
    const valores = [c.id, p.codigo, ...CAMPOS.map((k) => p[k]), p.lat, p.lng, p.geo, JSON.stringify(p.investigacion), inicial];
    s.push(
      `INSERT INTO prospectos (${columnas.join(', ')}) VALUES (${valores.map(literal).join(', ')})\n` +
        `  ON CONFLICT(campana, codigo) DO UPDATE SET ${[...CAMPOS.map(conservar), ...geo, 'investigacion = excluded.investigacion'].join(', ')}, ` +
        "updated_at = datetime('now');",
    );
    if (p.descartar) {
      s.push(`UPDATE prospectos SET etapa = ${literal(descartado)} WHERE campana = ${literal(c.id)} AND codigo = ${literal(p.codigo)} AND etapa = ${literal(inicial)};`);
    }
  }
  for (const r of recursos) {
    const cuerpo = r.cuerpo ?? (o.leerArchivo ? o.leerArchivo(r.archivo) : '');
    /* D1 rechaza sentencias de más de 100 KB: un documento largo va en trozos. */
    const trozos = [];
    for (let i = 0; i < cuerpo.length; i += 40_000) trozos.push(cuerpo.slice(i, i + 40_000));
    s.push(
      `INSERT INTO recursos (slug, campana, titulo, cuerpo) VALUES (${literal(r.slug)}, ${literal(r.campana)}, ${literal(r.titulo)}, '${(trozos[0] ?? '').replace(/'/g, "''")}')\n` +
        "  ON CONFLICT(slug) DO UPDATE SET campana = excluded.campana, titulo = excluded.titulo, cuerpo = excluded.cuerpo, version = version + 1, updated_at = datetime('now');",
    );
    for (const t of trozos.slice(1)) s.push(`UPDATE recursos SET cuerpo = cuerpo || '${t.replace(/'/g, "''")}' WHERE slug = ${literal(r.slug)};`);
  }
  return `${s.join('\n')}\n`;
}
