/**
 * rutas.mjs — las rutas del panel: (subruta bajo el prefijo, fichero bajo src/rutas).
 *
 * Toda ruta se registra con `prerender: false` (index.mjs) y queda detrás de
 * la puerta por prefijo. `npm run verificar-puerta -- --codigo` lee ESTE
 * fichero: una ruta declarada aquí que no exista, o un fichero de ruta que no
 * esté declarado, hace fallar las pruebas.
 *
 * Cada ruta va como un par (patrón, fichero) en una sola línea.
 */

export const RUTAS = [
  ['', 'src/rutas/admin/index.astro'],
  ['/entrar', 'src/rutas/admin/entrar.astro'],
  ['/salir', 'src/rutas/admin/salir.ts'],
  ['/prospectos', 'src/rutas/admin/prospectos/index.astro'],
  ['/prospectos/nuevo', 'src/rutas/admin/prospectos/nuevo.astro'],
  ['/prospectos/campanas', 'src/rutas/admin/prospectos/campanas.astro'],
  ['/prospectos/mapa', 'src/rutas/admin/prospectos/mapa.astro'],
  ['/prospectos/embudo.csv', 'src/rutas/admin/prospectos/embudo.csv.ts'],
  ['/prospectos/recursos', 'src/rutas/admin/prospectos/recursos.astro'],
  ['/prospectos/recursos/[slug]', 'src/rutas/admin/prospectos/recurso.astro'],
  ['/prospectos/[id]', 'src/rutas/admin/prospectos/ficha.astro'],
];

/** Las secciones del menú del panel, con su subruta. */
export const SECCIONES = [
  { clave: 'inicio', etiqueta: 'Inicio', href: '' },
  { clave: 'prospectos', etiqueta: 'Prospectos', href: '/prospectos' },
];
