// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import panelProspeccion from './integracion/index.mjs';

/* La dirección donde va a vivir el panel: el dominio propio, o
   prospeccion.<tu-cuenta>.workers.dev si te quedas en workers.dev. */
const DOMINIO = 'prospeccion.example.workers.dev';

export default defineConfig({
  site: `https://${DOMINIO}`,
  output: 'static',
  adapter: cloudflare({ imageService: 'compile' }),
  integrations: [
    panelProspeccion({
      marca: {
        nombre: 'Mi prospección',   // el nombre que se ve en el panel
        acento: '#2a9d8f',          // el color de los botones
        dominio: DOMINIO,
        // soporte: '570000000000', // opcional: un WhatsApp con indicativo para el enlace de ayuda del pie
        // logo: '/logo.svg',       // opcional: un archivo dentro de public/
      },
      // panel: { saludo: 'Ana' },  // el nombre para el saludo de la portada
      // regional: { locale: 'es-CO', moneda: 'COP', zona: 'America/Bogota' },

      /* Todo lo de abajo es opcional: borra lo que no uses y valen los valores
         neutros. La lista completa está en docs/configuracion.md. */
      prospectos: {
        // Los niveles de prioridad: a quién buscar primero.
        niveles: [
          { id: 1, etiqueta: 'Nivel 1', color: '#2a9d8f' },
          { id: 2, etiqueta: 'Nivel 2', color: '#e9c46a' },
          { id: 3, etiqueta: 'Nivel 3', color: '#8d99ae' },
          { id: 9, etiqueta: 'Descartado', color: '#3d3d45', descarta: true },
        ],
        // Los rubros parten una campaña en listas, según la categoría de cada negocio.
        rubros: [
          { id: 'comida', etiqueta: 'Comida y bebida', palabras: ['panadería', 'café', 'restaurante'] },
          { id: 'belleza', etiqueta: 'Belleza', palabras: ['barbería', 'peluquería', 'spa'] },
        ],
        // Lo que ofreces en la llamada, con su precio (o null si es a la medida).
        llamada: {
          ofertas: [
            { id: 'basico', nombre: 'Plan básico', precio: 500000 },
            { id: 'a-medida', nombre: 'A la medida', precio: null },
          ],
        },
        // Dónde abre el mapa y dónde busca direcciones. `mapa: false` lo quita.
        mapa: { centro: [4.711, -74.0721], zoom: 13, pais: 'co', ciudad: 'Bogotá' },
        indicativo: '57',
      },
    }),
  ],
});
