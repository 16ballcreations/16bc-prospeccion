/**
 * config.mjs — leer y comprobar las opciones de `panelProspeccion()`.
 *
 * Lo que se escribe en `astro.config.mjs` se valida AQUÍ, al arrancar
 * `astro dev` o `astro build`, y no en tiempo de ejecución: un panel mal
 * configurado tiene que fallar en el computador de quien lo instala, con un
 * mensaje que diga qué falta, y no en el teléfono de quien lo usa.
 *
 * Sin zod a propósito: son pocas comprobaciones y se leen mejor escritas que
 * declaradas.
 *
 * @typedef {object} OpcionesPanel
 * @property {{ nombre: string, acento: string, dominio: string, logo?: string, soporte?: string }} marca
 *   `nombre`: el que se ve en el panel. `acento`: color hex de los botones.
 *   `dominio`: donde vive el panel. `logo` (opcional): ruta dentro de `public/`.
 *   `soporte` (opcional): WhatsApp con indicativo para el enlace de ayuda del pie.
 * @property {{ prefijo?: string, saludo?: string, fuente?: string }} [panel]
 * @property {{ locale?: string, moneda?: string, zona?: string }} [regional]
 * @property {object} [prospectos]  ver integracion/prospectos.mjs
 */

import { derivarAcento, esHex } from './color.mjs';
import { leerProspectos } from './prospectos.mjs';

const PREFIJO = /^\/[a-z0-9-]+$/;

class ErrorDeConfig extends Error {
  constructor(mensaje) {
    super(`[panel-prospeccion] ${mensaje}`);
    this.name = 'ErrorDeConfig';
  }
}

/** El dominio, sin esquema ni barra: 'prospeccion.example.workers.dev'. */
function normalizarDominio(valor) {
  if (typeof valor !== 'string' || !valor.trim()) {
    throw new ErrorDeConfig('Falta `marca.dominio`: donde vive el panel, por ejemplo «prospeccion.example.workers.dev».');
  }
  const crudo = valor.trim();
  try {
    const url = new URL(/^https?:\/\//.test(crudo) ? crudo : `https://${crudo}`);
    return url.host;
  } catch {
    throw new ErrorDeConfig(`\`marca.dominio\` no es un dominio válido: «${valor}».`);
  }
}

/** El número de WhatsApp en el formato de wa.me: solo dígitos, con indicativo. `null` si no se dio. */
function normalizarWhatsapp(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  const digitos = String(valor).replace(/[^\d]/g, '');
  if (digitos.length < 10 || digitos.length > 15) {
    throw new ErrorDeConfig(
      '`marca.soporte` es un WhatsApp con indicativo, solo dígitos, por ejemplo «570000000000». ' +
        'Es el enlace de ayuda del pie del panel. Si no lo quieres, bórralo.',
    );
  }
  return digitos;
}

/**
 * @param {OpcionesPanel} opciones
 */
export function leerOpciones(opciones) {
  if (!opciones || typeof opciones !== 'object') {
    throw new ErrorDeConfig('panelProspeccion() necesita sus opciones: { marca: { nombre, acento, dominio } }.');
  }
  const { marca, panel = {}, regional = {}, prospectos = {}, ...resto } = opciones;
  const sobrantes = Object.keys(resto);
  if (sobrantes.length) {
    throw new ErrorDeConfig(`Opción desconocida: ${sobrantes.join(', ')}. Las opciones son: marca, panel, regional, prospectos.`);
  }

  if (!marca || typeof marca !== 'object') throw new ErrorDeConfig('Falta `marca`.');
  const nombre = String(marca.nombre ?? '').trim();
  if (!nombre) throw new ErrorDeConfig('Falta `marca.nombre`: el nombre que se ve en el panel.');
  if (!esHex(marca.acento)) {
    throw new ErrorDeConfig(`\`marca.acento\` tiene que ser un color hex («#2a9d8f»). Llegó: «${marca.acento}».`);
  }
  if (marca.logo !== undefined && (typeof marca.logo !== 'string' || !marca.logo.startsWith('/'))) {
    throw new ErrorDeConfig('`marca.logo` es una ruta dentro de `public/` que empieza por «/», por ejemplo «/logo-panel.svg».');
  }

  const prefijo = panel.prefijo ?? '/admin';
  if (!PREFIJO.test(prefijo)) {
    throw new ErrorDeConfig('`panel.prefijo` es una sola palabra con barra delante, por ejemplo «/admin».');
  }

  const whatsapp = normalizarWhatsapp(marca.soporte);

  return {
    marca: {
      nombre,
      logo: marca.logo ?? null,
      dominio: normalizarDominio(marca.dominio),
      ...derivarAcento(marca.acento),
    },
    soporte: whatsapp ? { whatsapp, mensaje: `Hola, necesito ayuda con el panel de ${nombre}.` } : null,
    panel: {
      prefijo,
      saludo: panel.saludo ? String(panel.saludo).trim().split(/\s+/)[0] : null,
      fuente: panel.fuente ?? null,
    },
    /* Los nombres del binding de D1 y del secreto: fijos, los mismos de wrangler.jsonc. */
    bindings: { db: 'DB', secreto: 'ADMIN_CLAVE_HASH' },
    regional: {
      locale: regional.locale ?? 'es-CO',
      moneda: regional.moneda ?? 'COP',
      zona: regional.zona ?? 'America/Bogota',
    },
    prospectos: leerProspectos(prospectos, ErrorDeConfig),
  };
}
