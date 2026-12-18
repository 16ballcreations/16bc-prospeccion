/**
 * escribir.ts — las ÚNICAS escrituras de la prospección, con auditoría y
 * cerrojo por versión (src/nucleo/auditoria.ts).
 *
 * Las reglas del flujo:
 *
 *   - el primer mensaje se edita hasta que se marca enviado; enviarlo pasa
 *     de «inicio» a «contactado» y deja el seguimiento a N días;
 *   - agendar la llamada pasa a «reunión»; registrarla decide el próximo
 *     paso (sigue, lo piensa, no encaja → descartado);
 *   - el nivel que descarta lleva también a la etapa «descartado»;
 *   - editar el contacto, las notas o el primer mensaje lo marca «editado a
 *     mano», y recargar la campaña ya no lo pisa;
 *   - cada cambio deja su línea en el historial del prospecto.
 *
 * Lo nuevo: todo cambio de la ficha va con `version` (dos pestañas no se
 * pisan) y con su fila de auditoría en el mismo batch.
 */

import type { BaseEscritura, Sentencia } from '../nucleo/entorno';
import { actualizarConVersion, auditar, cerrojo, guardar, type MotivoFallo } from '../nucleo/auditoria';
import type { Campana, FilaProspecto } from './leer';
import { sinRubro } from './leer';
import {
  ASISTIO,
  cuandoLlamada,
  enlaceDeChat,
  enlaceDePerfil,
  esEnlace,
  etapaDe,
  etapasAntesDeLaLlamada,
  etiquetaEtapa,
  EVENTOS,
  fechaValida,
  FORMA_CAMPANA,
  idDeCampana,
  masDias,
  masDiasHabiles,
  normalizar,
  nivelEfectivo,
  RESULTADO,
  rubroDe,
  TEMPERATURA,
  type ConfigProspectos,
  type DatosLlamada,
  type TipoEvento,
} from './modelo';

export type Resultado =
  | { ok: true; id?: number | string; ancla?: string }
  | { ok: false; motivo: MotivoFallo | 'no-existe' | 'invalido'; detalle?: string; ancla?: string };

/** Lo que el panel escribe como próximo paso en cada momento del flujo. */
export const PASOS = {
  seguimiento: 'Seguimiento si no responde',
  registrar: 'Registrar la llamada',
  reagendar: 'Reagendar la llamada',
  loPiensa: 'Seguimiento: lo está pensando',
} as const;

/** Las acciones de la ficha. */
export const ACCIONES = ['mensaje', 'enviado', 'seguimiento', 'nivel', 'ubicar', 'agendar', 'registrar', 'contacto', 'notas', 'evento'] as const;
export type Accion = (typeof ACCIONES)[number];

export interface Contexto {
  /** Hoy en la zona del sitio, YYYY-MM-DD. */
  hoy: string;
  locale: string;
}

const fallo = (r: { ok: boolean; motivo?: MotivoFallo }, ancla?: string): Resultado => (r.ok ? { ok: true, ancla } : { ok: false, motivo: r.motivo!, ancla });

function evento(db: BaseEscritura, id: number, tipo: TipoEvento, texto: string, datos?: unknown): Sentencia {
  return db
    .prepare('INSERT INTO prospecto_eventos (prospecto_id, tipo, texto, datos) VALUES (?1, ?2, ?3, ?4)')
    .bind(id, tipo, texto, datos === undefined ? null : JSON.stringify(datos));
}

const texto = (f: Record<string, string | undefined>, k: string, tope = 300) =>
  String(f[k] ?? '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .slice(0, tope);

/**
 * Una acción de la ficha. `f` es el formulario como texto; `f.version` la
 * versión que se leyó al abrir la ficha.
 */
export async function aplicarAccion(
  db: BaseEscritura,
  cfg: ConfigProspectos,
  p: FilaProspecto,
  accion: string,
  f: Record<string, string | undefined>,
  ctx: Contexto,
): Promise<Resultado> {
  const version = Number(f.version);
  const ev: Sentencia[] = [];
  const cambio = (de: string, a: string, extra = '') =>
    ev.push(evento(db, p.id, 'etapa', `${etiquetaEtapa(cfg, de)} → ${etiquetaEtapa(cfg, a)}${extra}`));
  /** El UPDATE con versión, su cerrojo y después los eventos: o entra todo o nada. */
  const confirmar = async (campos: Record<string, unknown>, acc: Accion, ancla: string, antes?: unknown): Promise<Resultado> => {
    const r = await guardar(db, [
      actualizarConVersion(db, 'prospectos', p.id, version, campos),
      cerrojo(db, { entidad: 'prospecto', entidadId: p.id, accion: acc, antes }),
      ...ev,
    ]);
    return fallo(r, ancla);
  };
  const nada = (ancla: string): Resultado => ({ ok: true, ancla });
  const invalido = (detalle: string, ancla: string): Resultado => ({ ok: false, motivo: 'invalido', detalle, ancla });

  const inicio = etapaDe(cfg, 'inicio');
  const descartado = etapaDe(cfg, 'descartado');
  const reunion = etapaDe(cfg, 'reunion');

  switch (accion) {
    case 'mensaje':
    case 'enviado': {
      /* El primer mensaje se puede editar hasta marcarlo enviado; después queda fijo. */
      const escrito = f.mensaje === undefined ? null : texto(f, 'mensaje', 4000);
      const editable = p.etapa === inicio && escrito !== null;
      const campos: Record<string, unknown> = {};
      if (editable && escrito !== (p.mensaje ?? '').trim()) Object.assign(campos, { mensaje: escrito || null, mensaje_editado: 1 });
      if (accion === 'mensaje') return Object.keys(campos).length ? confirmar(campos, 'mensaje', '#mensaje') : nada('#mensaje');
      const enviado = editable ? escrito : (p.mensaje ?? '');
      ev.push(evento(db, p.id, 'mensaje', `Primer mensaje enviado por ${p.canal || 'chat'}.${enviado ? `\n\n${enviado}` : ''}`));
      if (p.etapa === inicio) {
        campos.etapa = etapaDe(cfg, 'contactado');
        cambio(p.etapa, campos.etapa as string);
      }
      Object.assign(campos, { proxima_accion: PASOS.seguimiento, proxima_fecha: masDias(ctx.hoy, cfg.plazos.seguimiento) });
      return confirmar(campos, 'enviado', '#seguimiento');
    }

    case 'seguimiento': {
      const etapa = cfg.etapas.some((e) => e.id === f.etapa) ? f.etapa! : p.etapa;
      const siguiente = texto(f, 'proxima_accion', 200) || null;
      const fecha = f.proxima_fecha ? f.proxima_fecha.trim() : '';
      if (fecha && !fechaValida(fecha)) return invalido('Esa fecha no existe. Elígela en el calendario.', '#seguimiento');
      if (etapa !== p.etapa) cambio(p.etapa, etapa);
      if (etapa === p.etapa && siguiente === p.proxima_accion && (fecha || null) === p.proxima_fecha) return nada('#seguimiento');
      return confirmar({ etapa, proxima_accion: siguiente, proxima_fecha: fecha || null }, 'seguimiento', '#seguimiento', {
        etapa: p.etapa,
        proxima_accion: p.proxima_accion,
        proxima_fecha: p.proxima_fecha,
      });
    }

    case 'nivel': {
      const antes = nivelEfectivo(cfg, p.nivel, p.nivel_investigacion);
      const volver = f.reset === '1';
      const elegida = Number(f.nivel);
      if (!volver && !cfg.niveles.some((x) => x.id === elegida)) return invalido('Elige uno de la lista.', '#nivel');
      const nueva = volver ? null : elegida;
      if (nueva === p.nivel) return nada('#nivel');
      const despues = nivelEfectivo(cfg, nueva, p.nivel_investigacion);
      const campos: Record<string, unknown> = { nivel: nueva };
      if (despues.id !== antes.id) {
        ev.push(
          evento(db, p.id, 'nota', `${cfg.textos.nivel}: ${antes.etiqueta} → ${despues.etiqueta}${volver ? ', el de la investigación' : ''}.`),
        );
      }
      /* El nivel que descarta lleva también a la etapa. */
      if (despues.descarta && p.etapa !== descartado) {
        campos.etapa = descartado;
        cambio(p.etapa, descartado);
      }
      return confirmar(campos, 'nivel', '#nivel', { nivel: p.nivel, etapa: p.etapa });
    }

    case 'ubicar': {
      const lat = Number.parseFloat(f.lat ?? '');
      const lng = Number.parseFloat(f.lng ?? '');
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return invalido('Marca el punto en el mapa antes de guardar.', '#ubicacion');
      ev.push(evento(db, p.id, 'nota', 'Ubicación marcada a mano en el mapa.'));
      return confirmar({ lat, lng, geo: 'manual' }, 'ubicar', '#ubicacion', { lat: p.lat, lng: p.lng, geo: p.geo });
    }

    case 'agendar': {
      const fecha = (f.fecha ?? '').trim();
      const hora = (f.hora ?? '').trim();
      if (!fechaValida(fecha) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return invalido('Elige la fecha y la hora de la llamada.', '#llamada');
      const medio = cfg.llamada.medios.find((m) => m.id === f.medio) ?? cfg.llamada.medios[0]!;
      const sello = `${fecha}T${hora}`;
      const datos: DatosLlamada = { estado: 'agendada', fecha: sello, medio: medio.id };
      ev.push(evento(db, p.id, 'reunion', `Llamada agendada · ${cuandoLlamada(sello, ctx.locale)} · ${medio.etiqueta.toLowerCase()}`, datos));
      const campos: Record<string, unknown> = { proxima_accion: PASOS.registrar, proxima_fecha: fecha };
      if (etapasAntesDeLaLlamada(cfg).includes(p.etapa)) {
        campos.etapa = reunion;
        cambio(p.etapa, reunion);
      }
      return confirmar(campos, 'agendar', '#llamada');
    }

    case 'registrar': {
      const t = (k: string) => texto(f, k);
      const asistio = (t('asistio') in ASISTIO ? t('asistio') : 'si') as keyof typeof ASISTIO;
      const resultado = (t('resultado') in RESULTADO ? t('resultado') : 'lo_piensa') as keyof typeof RESULTADO;
      const proximaFecha = fechaValida(t('proximo_fecha')) ? t('proximo_fecha') : null;
      const oferta = cfg.llamada.ofertas.find((o) => o.id === t('oferta')) ?? null;
      const duracion = Number.parseInt(t('duracion'), 10);
      const datos: DatosLlamada = {
        estado: asistio === 'si' ? 'realizada' : asistio === 'no' ? 'no_asistio' : 'reprogramada',
        asistio,
        duracion: Number.isFinite(duracion) && duracion >= 0 && duracion <= 600 ? duracion : null,
        meta: t('meta'),
        dolor: t('dolor'),
        decide: t('decide'),
        fecha_clave: t('fecha_clave'),
        presupuesto: t('presupuesto'),
        oferta: oferta?.id ?? null,
        temperatura: t('temperatura') in TEMPERATURA ? (t('temperatura') as keyof typeof TEMPERATURA) : null,
        objeciones: t('objeciones'),
        resultado: asistio === 'si' ? resultado : null,
        proximo: t('proximo'),
        proximo_fecha: proximaFecha,
        aprendizaje: t('aprendizaje'),
      };
      let etapa = p.etapa;
      let siguiente: string | null;
      let fecha: string | null;
      let resumen: string;
      if (asistio !== 'si') {
        resumen = asistio === 'no' ? 'LLAMADA NO REALIZADA · no se presentó' : 'LLAMADA REPROGRAMADA';
        siguiente = PASOS.reagendar;
        fecha = proximaFecha ?? masDias(ctx.hoy, cfg.plazos.reagendar);
      } else {
        const lineas = (
          [
            ['Meta', datos.meta],
            ['Dolor', datos.dolor],
            ['Decide', datos.decide],
            ['Fecha clave', datos.fecha_clave],
            ['Presupuesto', datos.presupuesto || 'no lo mencionó'],
            [cfg.textos.oferta, oferta?.nombre ?? ''],
            ['Objeciones', datos.objeciones],
            ['Próximo paso', [datos.proximo, datos.proximo_fecha].filter(Boolean).join(' · ')],
            ['Aprendizaje', datos.aprendizaje],
          ] as Array<[string, unknown]>
        )
          .filter(([, x]) => x)
          .map(([k, x]) => `${k}: ${x}`);
        resumen =
          ['LLAMADA REALIZADA', datos.duracion ? `${datos.duracion} min` : '', datos.temperatura ? TEMPERATURA[datos.temperatura].toLowerCase() : '', RESULTADO[resultado]]
            .filter(Boolean)
            .join(' · ') + (lineas.length ? `\n${lineas.join('\n')}` : '');
        if (resultado === 'sigue') {
          siguiente = cfg.llamada.siguientePaso;
          fecha = masDiasHabiles(ctx.hoy, cfg.plazos.trasLlamada);
        } else if (resultado === 'lo_piensa') {
          siguiente = (datos.proximo as string) || PASOS.loPiensa;
          fecha = proximaFecha ?? masDias(ctx.hoy, cfg.plazos.loPiensa);
        } else {
          etapa = descartado;
          siguiente = null;
          fecha = null;
        }
      }
      if (etapa !== descartado && etapasAntesDeLaLlamada(cfg).includes(p.etapa)) etapa = reunion;
      ev.push(evento(db, p.id, 'reunion', resumen, datos));
      if (etapa !== p.etapa) cambio(p.etapa, etapa, etapa === descartado ? ' · no encaja' : '');
      return confirmar({ etapa, proxima_accion: siguiente, proxima_fecha: fecha }, 'registrar', '#llamada');
    }

    case 'contacto': {
      const t = (k: string) => texto(f, k);
      const nuevo: Record<string, string> = {
        canal: t('canal'),
        enlace: enlaceDeChat(t('enlace'), cfg.indicativo),
        respaldo: t('respaldo'),
        direccion: t('direccion'),
        barrio: t('barrio'),
        instagram: enlaceDePerfil(t('instagram'), 'https://www.instagram.com/'),
        facebook: t('facebook'),
        tiktok: enlaceDePerfil(t('tiktok'), 'https://www.tiktok.com/@'),
        web: t('web'),
        telefono: t('telefono'),
        correo: t('correo'),
        correo_fuente: t('correo_fuente'),
      };
      const ETIQUETAS: Record<string, string> = {
        canal: 'Escribir por',
        enlace: 'Enlace',
        respaldo: 'Respaldo',
        direccion: 'Dirección',
        barrio: 'Barrio',
        instagram: 'Instagram',
        facebook: 'Facebook',
        tiktok: 'TikTok',
        web: 'Web',
        telefono: 'Teléfono',
        correo: 'Correo',
        correo_fuente: 'Dónde encontramos el correo',
      };
      const fila = p as unknown as Record<string, string | null>;
      const cambiados = Object.keys(nuevo).filter((k) => (fila[k] ?? '') !== nuevo[k]);
      if (!cambiados.length) return nada('#contacto');
      ev.push(evento(db, p.id, 'nota', `Contacto editado:\n${cambiados.map((k) => `${ETIQUETAS[k]}: ${fila[k] || '—'} → ${nuevo[k] || '—'}`).join('\n')}`));
      const campos: Record<string, unknown> = Object.fromEntries(Object.entries(nuevo).map(([k, v]) => [k, v || null]));
      campos.contacto_editado = 1;
      if (cambiados.includes('direccion')) campos.dir_fuente = 'editada en el panel';
      return confirmar(campos, 'contacto', '#contacto', Object.fromEntries(cambiados.map((k) => [k, fila[k]])));
    }

    case 'notas': {
      const gancho = texto(f, 'gancho', 3000);
      const nota = texto(f, 'nota', 3000);
      const cambiados = [gancho !== (p.gancho ?? '') ? 'el gancho' : '', nota !== (p.nota ?? '') ? 'la nota de la verificación' : ''].filter(Boolean);
      if (!cambiados.length) return nada('#notas');
      ev.push(evento(db, p.id, 'nota', `Notas editadas: ${cambiados.join(' y ')}.`));
      return confirmar({ gancho: gancho || null, nota: nota || null, notas_editadas: 1 }, 'notas', '#notas', { gancho: p.gancho, nota: p.nota });
    }

    case 'evento': {
      /* Anotar no cambia la ficha: no lleva versión (dos notas a la vez entran las dos). */
      const tipo = (['respuesta', 'mensaje', 'visita', 'reunion', 'nota'] as const).find((k) => k === f.tipo) ?? 'nota';
      const detalle = texto(f, 'texto', 2000);
      if (!detalle) return invalido('Escribe qué pasó.', '#anotar');
      const r = await guardar(db, [
        evento(db, p.id, tipo, detalle),
        db.prepare("UPDATE prospectos SET updated_at = datetime('now') WHERE id = ?1").bind(p.id),
        auditar(db, { entidad: 'prospecto', entidadId: p.id, accion: 'evento', nota: EVENTOS[tipo] }),
      ]);
      return fallo(r, '#historial');
    }
  }
  return invalido('Esa acción no existe.', '');
}

/* ------------------------------------------------------------ alta a mano */

export interface ValoresNuevo {
  campana: string;
  /** Con `campana = '__nueva'`: el nombre de la campaña nueva. */
  zona?: string;
  negocio: string;
  categoria?: string;
  barrio?: string;
  direccion?: string;
  canal?: string;
  enlace?: string;
  instagram?: string;
  facebook?: string;
  telefono?: string;
  web?: string;
  gancho?: string;
  mensaje?: string;
  nivel?: string;
}

export const NUEVA_CAMPANA = '__nueva';

/** Un prospecto agregado a mano: código N001, N002… dentro de su campaña, al final de la lista. */
export async function crearProspecto(db: BaseEscritura, cfg: ConfigProspectos, v: ValoresNuevo, ctx: Contexto): Promise<Resultado> {
  const negocio = (v.negocio ?? '').trim().slice(0, 160);
  if (!negocio) return { ok: false, motivo: 'invalido', detalle: 'Falta el nombre del negocio.' };
  let campana = (v.campana ?? '').trim();
  let nombreCampana: string | null = null;
  if (campana === NUEVA_CAMPANA) {
    nombreCampana = (v.zona ?? '').trim().slice(0, 80);
    campana = idDeCampana(nombreCampana, ctx.hoy);
    if (!campana) return { ok: false, motivo: 'invalido', detalle: 'Escribe el nombre de la campaña nueva.' };
    nombreCampana = `${nombreCampana} · ${ctx.hoy.slice(0, 7)}`;
  } else if (!FORMA_CAMPANA.test(campana)) {
    return { ok: false, motivo: 'invalido', detalle: 'Elige una campaña.' };
  } else if (!(await db.prepare('SELECT 1 AS si FROM campanas WHERE id = ?1').bind(campana).first())) {
    return { ok: false, motivo: 'invalido', detalle: 'Esa campaña ya no existe.' };
  }
  const elegida = Number(v.nivel);
  const nivel = cfg.niveles.find((p) => p.id === elegida) ?? cfg.niveles.find((p) => p.id === cfg.nivelNuevo)!;
  const etapa = nivel.descarta ? etapaDe(cfg, 'descartado') : etapaDe(cfg, 'inicio');
  const t = (k: keyof ValoresNuevo, tope = 300) => String(v[k] ?? '').trim().slice(0, tope) || null;
  const enlace = enlaceDeChat(t('enlace') ?? '', cfg.indicativo) || null;
  const instagram = enlaceDePerfil(t('instagram') ?? '', 'https://www.instagram.com/') || null;
  const canal = t('canal');

  for (let intento = 0; intento < 3; intento++) {
    const s = await db
      .prepare(
        "SELECT MAX(puesto) AS puesto, MAX(CASE WHEN codigo GLOB 'N[0-9]*' THEN CAST(SUBSTR(codigo, 2) AS INTEGER) END) AS n FROM prospectos WHERE campana = ?1",
      )
      .bind(campana)
      .first<{ puesto: number | null; n: number | null }>();
    const codigo = `N${String((s?.n ?? 0) + 1 + intento).padStart(3, '0')}`;
    const delNuevo = 'SELECT id FROM prospectos WHERE campana = ?1 AND codigo = ?2';
    const r = await guardar(db, [
      ...(nombreCampana ? [db.prepare('INSERT OR IGNORE INTO campanas (id, nombre) VALUES (?1, ?2)').bind(campana, nombreCampana)] : []),
      db
        .prepare(
          `INSERT INTO prospectos (campana, codigo, negocio, categoria, rubro, barrio, direccion, dir_fuente, puesto, canal, enlace, instagram, facebook,
                                   telefono, web, gancho, mensaje, investigacion, nivel, etapa)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'manual', ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)`,
        )
        .bind(
          campana,
          codigo,
          negocio,
          t('categoria'),
          cfg.rubros.length ? (rubroDe(cfg, t('categoria')) ?? '') : null,
          t('barrio'),
          t('direccion'),
          (s?.puesto ?? 0) + 1,
          canal && cfg.canales.includes(canal) ? canal : (canal ?? null),
          esEnlace(enlace) ? enlace : null,
          esEnlace(instagram) ? instagram : null,
          esEnlace(t('facebook')) ? t('facebook') : null,
          t('telefono'),
          t('web'),
          t('gancho', 2000),
          t('mensaje', 4000),
          JSON.stringify({ origen: 'manual', creado: ctx.hoy }),
          nivel.id,
          etapa,
        ),
      db
        .prepare(`INSERT INTO prospecto_eventos (prospecto_id, tipo, texto) SELECT id, 'nota', ?3 FROM prospectos WHERE campana = ?1 AND codigo = ?2`)
        .bind(campana, codigo, `Agregado a mano en el panel, con ${cfg.textos.nivel.toLowerCase()} «${nivel.etiqueta}».`),
      db
        .prepare(`INSERT INTO auditoria (entidad, entidad_id, accion) SELECT 'prospecto', CAST(id AS TEXT), 'crear' FROM prospectos WHERE campana = ?1 AND codigo = ?2`)
        .bind(campana, codigo),
    ]);
    if (r.ok) {
      const f = await db.prepare(delNuevo).bind(campana, codigo).first<{ id: number }>();
      return { ok: true, id: f?.id };
    }
    if (r.motivo !== 'repetido') return { ok: false, motivo: r.motivo };
  }
  return { ok: false, motivo: 'repetido' };
}

/* ------------------------------------------------------------------ rubros */

/**
 * Da rubro a los prospectos que no tienen (cargas nuevas): el de su
 * categoría, o '' si ninguna palabra coincide (así no se revisan cada vez).
 * Sin rubros en la config no hace nada.
 */
export async function rellenarRubros(db: BaseEscritura, cfg: ConfigProspectos): Promise<number> {
  if (!cfg.rubros.length) return 0;
  const filas = await sinRubro(db);
  if (!filas.length) return 0;
  const st = 'UPDATE prospectos SET rubro = ?1 WHERE id = ?2 AND rubro IS NULL';
  await db.batch(filas.map((f) => db.prepare(st).bind(rubroDe(cfg, f.categoria) ?? '', f.id)));
  return filas.length;
}

/* --------------------------------------------------------------- recursos */

export const FORMA_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const TOPE_RECURSO = 200_000;

export async function crearRecurso(db: BaseEscritura, d: { titulo: string; campana: string | null; cuerpo: string }): Promise<Resultado> {
  const titulo = d.titulo.trim().slice(0, 160);
  if (!titulo) return { ok: false, motivo: 'invalido', detalle: 'Escribe el título.' };
  if (d.cuerpo.length > TOPE_RECURSO) return { ok: false, motivo: 'invalido', detalle: 'El documento es demasiado largo.' };
  const base = normalizar(titulo).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'recurso';
  for (let i = 1; i < 50; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const r = await guardar(db, [
      db.prepare('INSERT INTO recursos (slug, campana, titulo, cuerpo) VALUES (?1, ?2, ?3, ?4)').bind(slug, d.campana || null, titulo, d.cuerpo),
      auditar(db, { entidad: 'recurso', entidadId: slug, accion: 'crear' }),
    ]);
    if (r.ok) return { ok: true, id: slug };
    if (r.motivo !== 'repetido') return fallo(r);
  }
  return { ok: false, motivo: 'repetido' };
}

export async function guardarRecurso(
  db: BaseEscritura,
  slug: string,
  version: number,
  d: { titulo: string; campana: string | null; cuerpo: string },
  antes?: unknown,
): Promise<Resultado> {
  const titulo = d.titulo.trim().slice(0, 160);
  if (!titulo) return { ok: false, motivo: 'invalido', detalle: 'Escribe el título.' };
  if (d.cuerpo.length > TOPE_RECURSO) return { ok: false, motivo: 'invalido', detalle: 'El documento es demasiado largo.' };
  const r = await guardar(db, [
    db
      .prepare(
        `UPDATE recursos SET titulo = ?3, campana = ?4, cuerpo = ?5, version = version + 1, updated_at = datetime('now') WHERE slug = ?1 AND version = ?2`,
      )
      .bind(slug, version, titulo, d.campana || null, d.cuerpo.replace(/\r\n?/g, '\n')),
    cerrojo(db, { entidad: 'recurso', entidadId: slug, accion: 'editar', antes }),
  ]);
  return fallo(r);
}

export async function borrarRecurso(db: BaseEscritura, slug: string, version: number, antes?: unknown): Promise<Resultado> {
  const r = await guardar(db, [
    db.prepare('DELETE FROM recursos WHERE slug = ?1 AND version = ?2').bind(slug, version),
    cerrojo(db, { entidad: 'recurso', entidadId: slug, accion: 'borrar', antes }),
  ]);
  return fallo(r);
}

/* --------------------------------------------------------------- borrar */

/**
 * Borra un prospecto con su historial. La fila entera queda en la auditoría
 * (`antes`): es lo que permite rehacerlo a mano. Ojo: si sigue en el JSON de
 * su campaña, recargarla lo vuelve a crear, sin lo trabajado.
 */
export async function borrarProspecto(db: BaseEscritura, p: FilaProspecto, version: number): Promise<Resultado> {
  const r = await guardar(db, [
    db.prepare('DELETE FROM prospecto_eventos WHERE prospecto_id = ?1').bind(p.id),
    db.prepare('DELETE FROM prospectos WHERE id = ?1 AND version = ?2').bind(p.id, version),
    cerrojo(db, { entidad: 'prospecto', entidadId: p.id, accion: 'borrar', antes: p, nota: p.negocio }),
  ]);
  return fallo(r);
}

/* --------------------------------------------------------------- campañas */

export interface ValoresCampana {
  nombre: string;
  lugar?: string;
  lat?: string;
  lng?: string;
}

/**
 * Edita el nombre, el lugar y el punto de partida de una campaña. El id (el
 * slug) no cambia: es lo que une la campaña con su JSON. Queda marcada como
 * editada: recargar el JSON ya no pisa estos campos.
 */
export async function guardarCampana(db: BaseEscritura, c: Campana, version: number, v: ValoresCampana): Promise<Resultado> {
  const nombre = (v.nombre ?? '').trim().slice(0, 80);
  if (!nombre) return { ok: false, motivo: 'invalido', detalle: 'Escribe el nombre de la campaña.' };
  const lugar = (v.lugar ?? '').trim().slice(0, 160) || null;
  const latTxt = (v.lat ?? '').trim().replace(',', '.');
  const lngTxt = (v.lng ?? '').trim().replace(',', '.');
  let lat: number | null = null;
  let lng: number | null = null;
  if (latTxt || lngTxt) {
    lat = Number(latTxt);
    lng = Number(lngTxt);
    if (!latTxt || !lngTxt || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return { ok: false, motivo: 'invalido', detalle: 'El punto de partida necesita latitud y longitud válidas (o déjalas las dos vacías).' };
    }
  }
  if (nombre === c.nombre && lugar === c.lugar && lat === c.origen_lat && lng === c.origen_lng) return { ok: true };
  const r = await guardar(db, [
    actualizarConVersion(db, 'campanas', c.id, version, { nombre, lugar, origen_lat: lat, origen_lng: lng, editada: 1 }),
    cerrojo(db, { entidad: 'campana', entidadId: c.id, accion: 'editar', antes: { nombre: c.nombre, lugar: c.lugar, origen_lat: c.origen_lat, origen_lng: c.origen_lng } }),
  ]);
  return fallo(r);
}

/**
 * Borra una campaña con TODOS sus prospectos y su historial. Sus recursos no
 * se borran: pasan a «General». El cerrojo va tras el DELETE de la campaña:
 * si otra pestaña la cambió, no se borra nada.
 */
export async function borrarCampana(db: BaseEscritura, c: Campana, version: number): Promise<Resultado> {
  const r = await guardar(db, [
    db.prepare('DELETE FROM prospecto_eventos WHERE prospecto_id IN (SELECT id FROM prospectos WHERE campana = ?1)').bind(c.id),
    db.prepare('DELETE FROM prospectos WHERE campana = ?1').bind(c.id),
    db.prepare('UPDATE recursos SET campana = NULL WHERE campana = ?1').bind(c.id),
    db.prepare('DELETE FROM campanas WHERE id = ?1 AND version = ?2').bind(c.id, version),
    cerrojo(db, { entidad: 'campana', entidadId: c.id, accion: 'borrar', antes: { nombre: c.nombre, lugar: c.lugar, prospectos: c.prospectos }, nota: c.nombre }),
  ]);
  return fallo(r);
}
