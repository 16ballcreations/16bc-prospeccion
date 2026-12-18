# Configuración del panel

Todo se configura en `astro.config.mjs`, en las opciones de `panelProspeccion()`. Las opciones se comprueban al arrancar `astro dev` o `astro build`: una opción mal escrita (por ejemplo `bolas`) hace fallar el arranque con su nombre, en tu computador y no en el teléfono de quien usa el panel.

```js
panelProspeccion({
  marca: {
    nombre: 'Mi prospección',          // obligatorio: el nombre que se ve en el panel
    acento: '#2a9d8f',                 // obligatorio: el color de los botones, en hex
    dominio: 'prospeccion.example.workers.dev', // obligatorio: donde vive el panel
    soporte: '570000000000',           // opcional: WhatsApp con indicativo para el enlace de ayuda del pie
    logo: '/logo.svg',                 // opcional: un archivo dentro de public/
  },
  panel: { prefijo: '/admin', saludo: 'Ana', fuente: null },        // opcional
  regional: { locale: 'es-CO', moneda: 'COP', zona: 'America/Bogota' }, // opcional
  prospectos: { /* opcional: la tabla de abajo */ },
})
```

## `marca`, `panel` y `regional`

| Opción | Por defecto | Qué es |
|---|---|---|
| `marca.nombre` | — | El nombre que se ve en la barra, en el título y en «Entrar». |
| `marca.acento` | — | Un color hex. Si no se lee bien sobre el fondo oscuro, el panel lo aclara para el texto y lo avisa al compilar; como relleno de botón se usa tal cual. |
| `marca.dominio` | — | La dirección del panel, sin `https://`. Sale en el pie. |
| `marca.soporte` | sin enlace | Un WhatsApp con indicativo, solo dígitos. Si lo das, el pie lleva «¿Algo no cuadra? Escribe a soporte». |
| `marca.logo` | sin logo | Una ruta dentro de `public/` que empieza por `/`. Va en la barra y como icono. |
| `panel.prefijo` | `/admin` | Dónde vive el panel. Una sola palabra con barra delante. |
| `panel.saludo` | sin nombre | El nombre de pila para el saludo de la portada. |
| `panel.fuente` | la del sistema | Una pila de fuentes CSS. |
| `regional.locale` | `es-CO` | El idioma de fechas y precios. |
| `regional.moneda` | `COP` | La moneda de los precios de las ofertas. |
| `regional.zona` | `America/Bogota` | La zona horaria de «hoy», «para hoy» y el saludo. |

Los nombres del binding de D1 (`DB`) y del secreto de la clave (`ADMIN_CLAVE_HASH`) son fijos.

## `prospectos`

Todo es opcional: sin nada, valen los valores por defecto.

| Opción | Por defecto | Qué es |
|---|---|---|
| `etapas` | Por contactar, Contactado, Respondió, Reunión, Propuesta, Cliente, Descartado | El embudo, en orden: `{ id, etiqueta, tipo? }`. El `id` va en la base: no se cambia una vez hay prospectos. Cinco `tipo` son obligatorios porque el panel los usa: `inicio` (donde nace), `contactado` («Ya lo envié»), `reunion` (la llamada), `ganado` y `descartado`. Hay además `respondio` y `propuesta`, y etapas sin tipo. |
| `niveles` | Nivel 1, 2, 3 y Descartado (9) | La prioridad: `{ id: 0–99, etiqueta, color?, descarta? }`. Como mucho uno `descarta`: elegirlo lleva también a la etapa `descartado`. La lista se ordena por el orden de aquí. |
| `nivelNuevo` | el segundo que no descarta (2) | El nivel de un prospecto que no trae ninguno. |
| `canales` | WhatsApp, Instagram, Facebook, Correo, Llamada, Visita | «Escribir por». |
| `rubros` | ninguno | `{ id, etiqueta, palabras }`. Parten cada campaña en listas: un prospecto cae en el rubro cuya palabra aparece en su categoría (sin tildes ni mayúsculas). Se asignan solos al abrir la lista. |
| `llamada.medios` | Videollamada, Llamada, Visita | Cómo se agenda la llamada. |
| `llamada.ofertas` | ninguna | `{ id, nombre, precio }` (precio en `regional.moneda`, o `null`). Sin ofertas, el registro de la llamada no pregunta por ella. |
| `llamada.siguientePaso` | «Enviar la propuesta» | El próximo paso cuando la llamada sale bien. |
| `plazos` | `{ seguimiento: 3, trasLlamada: 2, loPiensa: 3, reagendar: 1 }` | Días hasta el próximo paso. `trasLlamada` cuenta días hábiles. |
| `mapa` | Bogotá: `{ centro: [4.711, -74.0721], zoom: 13, pais: 'co', ciudad: 'Bogotá' }` | Dónde abre el mapa sin puntos y dónde busca las direcciones (Nominatim de OpenStreetMap). `false` quita el mapa. Con el mapa en la config, igual empieza apagado: «Activar mapa» lo enciende en cada navegador (cookie `panel_mapa`) y, apagado, no se carga Leaflet. |
| `indicativo` | `'57'` | Un número de 10 cifras sin indicativo se vuelve `wa.me/<indicativo><número>`. |
| `textos` | `{ nivel: 'Nivel', oferta: 'Oferta candidata' }` | Cómo se llaman en pantalla. |

## Qué hace el panel

- **La lista** de una campaña, o de un rubro dentro de ella: el embudo con la cuenta de cada etapa, los niveles, la búsqueda y «Para hoy» (el próximo paso es hoy o ya pasó). Con `?ver=hoy` y sin campaña, «para hoy» de todas.
- **La ficha:** dónde y cómo escribirle, lo que viste (el gancho), el primer mensaje (se edita y se copia hasta «Ya lo envié», que lo pasa a contactado y agenda el seguimiento), la llamada (agendar y registrar: asistió, meta, dolor, quién decide, presupuesto, oferta, objeciones, resultado), el nivel, la ubicación en el mapa, el seguimiento y el historial.
- **Un solo menú:** Inicio, Prospectos, Campañas, Mapa (o «Activar mapa») y Recursos; a la derecha, los botones «+ Nuevo prospecto» y «Descargar en Excel».
- **Campañas:** cuántos prospectos tiene cada una, editar su nombre y lugar, y borrarla con todos sus prospectos e historial (pide marcar una casilla; sus recursos pasan a «General»).
- **Borrar un prospecto** con su historial, desde el botón rojo al final de su ficha (también con casilla). La fila completa queda en la auditoría.
- **Cada cambio** lleva cerrojo por versión (dos pestañas no se pisan) y queda en la auditoría y en el historial del prospecto.
- **Agregar a mano** un prospecto, en una campaña que ya existe o en una nueva.
- **El mapa** de la campaña, con el número del nivel en cada punto y el punto de partida. Empieza apagado: «Activar mapa» lo enciende en ese navegador y «Apagar el mapa» lo quita. Teselas de OpenStreetMap y Leaflet desde unpkg con su huella SRI.
- **Recursos:** guiones y notas en Markdown, por campaña o generales. Llegan con la campaña o se escriben en el panel. Las tablas y el código se ven como texto fijo. Todo pasa por un saneador de HTML con lista blanca.
- **Descargar en Excel** (`embudo.csv`): una fila por prospecto, con su etapa, nivel y la llamada, para revisar el embudo en Excel.
- **Avisos en la portada:** prospectos para hoy y llamadas que ya pasaron sin registrar.

## La puerta

- Una sola clave, guardada como hash PBKDF2 (100.000 iteraciones, SHA-256) en el secreto `ADMIN_CLAVE_HASH`. Sin el secreto, el panel responde 503: falla cerrado.
- Sesión en D1 con cookie `panel_sesion` (HttpOnly, Secure, SameSite=Strict, `Path=/admin`), 30 días, renovada al usarla. Salir borra la sesión de la base.
- 10 intentos fallidos en 15 minutos por IP y se bloquea.
- Todo POST del panel exige `Origin` del mismo sitio (403 si no). Solo GET, HEAD y POST.
- Toda respuesta del panel lleva `Cache-Control: no-store` y `X-Robots-Tag: noindex`.
- `npm run build` corre `verificar-puerta`: falla si alguna página del panel salió como fichero estático (el borde la serviría sin pasar por la puerta).
