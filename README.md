# Prospección · panel para conseguir clientes

Un panel privado en `/admin` para llevar tu prospección de punta a punta:

- **Campañas** de negocios por zona, cargadas desde un JSON con tu investigación, que se editan y se borran desde el panel.
- **La lista** con el embudo (Por contactar → Contactado → Respondió → Reunión → Propuesta → Cliente), los **niveles** de prioridad, los rubros y «Para hoy».
- **La ficha** de cada prospecto: dónde escribirle, lo que viste, el primer mensaje listo para copiar, la llamada (agendar y registrar), el seguimiento y el historial.
- **El mapa** de la campaña (opcional: se activa con un botón), **recursos** (guiones y notas en Markdown) y **la descarga en Excel** del embudo.

Corre en Cloudflare (Workers + D1) con el plan gratis, sin medio de pago. Es un proyecto Astro completo y autónomo: todo el código está en este repositorio.

Hecho por [16 Ball Creations](https://16ballcreations.com).

> **¿Eres un agente de IA montando esto?** Lee [AGENTS.md](AGENTS.md) primero.

## Lo que necesitas

1. **Node 22.23.4 o mayor** (`node -v`). Recomendado: 24.22.1.
2. **Una cuenta de Cloudflare** (la gratis basta).

## Montarlo

La guía completa, paso a paso y con la tabla de errores comunes, está en [docs/despliegue.md](docs/despliegue.md). En corto:

```powershell
npm ci
npm test                      # todo en verde antes de empezar
npx wrangler login
```

1. **Personaliza** `astro.config.mjs`: tu nombre, color, y tus niveles, rubros, ofertas y ciudad del mapa ([docs/configuracion.md](docs/configuracion.md)).
2. **La base y la clave en local:**

   ```powershell
   npm run migrar:local
   npm run hash-clave
   ```

   `hash-clave` muestra **una sola vez** una clave al azar (guárdala en tu gestor de claves) y su hash. Crea `.dev.vars` con el hash entre comillas simples: `ADMIN_CLAVE_HASH='pbkdf2$sha256$…'`.
3. **Tu primera campaña** (hay una de ejemplo, inventada, en `campanas/ejemplo.json`; el formato está en [docs/campanas.md](docs/campanas.md)):

   ```powershell
   npm run cargar-prospectos -- campanas/ejemplo.json --salida tmp/ejemplo.sql
   npx wrangler d1 execute prospeccion --local --persist-to .wrangler/state --file tmp/ejemplo.sql
   ```
4. **Probar en local:** `npm run build` y `npm run local`; abre http://localhost:8799/admin y entra con tu clave.
5. **Publicar:**

   ```powershell
   npx wrangler d1 create prospeccion      # copia el database_id en wrangler.jsonc
   npm run migrar:remoto
   npm run deploy
   npm run poner-clave -- prospeccion --produccion
   ```

   Hasta que corras `poner-clave`, el panel responde 503: está cerrado a propósito.

## El día a día

- **Cargar o recargar una campaña:** `cargar-prospectos` + `d1 execute --remote`. Recargar refresca la investigación y agrega los nuevos, pero nunca pisa lo trabajado en el panel (etapas, notas, mensajes editados, historial).
- **Agregar uno a mano:** el botón «+ Nuevo prospecto», a la derecha del menú.
- **Editar o borrar una campaña:** «Campañas» en el menú. Borrarla se lleva sus prospectos y su historial; sus recursos pasan a «General». Lo que edites ahí (nombre y lugar) no lo pisa recargar el JSON.
- **Borrar un prospecto:** al final de su ficha, «Borrar este prospecto». Si sigue en el JSON de la campaña, recargarla lo vuelve a crear.
- **El mapa:** empieza apagado; «Activar mapa» lo enciende en ese navegador hasta que lo apagues.
- **Revisar el embudo:** el botón «Descargar en Excel», a la derecha del menú.
- **Al actualizar el código:** corre `npm run migrar:remoto` antes de `npm run deploy`, por si hay migraciones nuevas en `migrations/`.

Tus campañas reales tienen datos de terceros: `.gitignore` deja fuera todo `campanas/` salvo el ejemplo. No las subas a un repositorio público.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Astro en modo desarrollo, en http://localhost:4321/admin |
| `npm run build` | Compila y corre `verificar-puerta` (falla si una página del panel queda expuesta) |
| `npm run local` | El Worker compilado en http://localhost:8799, con la base local |
| `npm run deploy` | Compila y publica en Cloudflare |
| `npm run migrar:local` / `migrar:remoto` | Aplica `migrations/` a la base local o a la de Cloudflare |
| `npm run hash-clave` | Genera una clave y su hash para `ADMIN_CLAVE_HASH` |
| `npm run poner-clave -- <worker> --produccion` | Pone la clave en el Worker publicado sin copiar ni pegar el hash |
| `npm run cargar-prospectos -- <campana.json>` | Convierte una campaña en SQL para D1 (no toca la base) |
| `npm test` | Las pruebas (puerta, sesión, clave, cerrojo, saneador, prospección, carga de campañas) |
| `npm run test:e2e` | De punta a punta contra el Worker compilado, con una base temporal (antes, `npm run build`) |
| `npm run check` | Comprobación de tipos (`astro check`) |

## Cómo está hecho

```
astro.config.mjs        la configuración: marca, regional y prospectos
integracion/            la integración de Astro: valida las opciones, registra las rutas y la puerta
src/nucleo/             la puerta, la sesión, la clave, los intentos, la auditoría, el saneador
src/prospectos/         el modelo, las lecturas y escrituras, el mapa y los avisos
src/rutas/admin/        las páginas del panel (registradas por integracion/rutas.mjs)
src/layouts/Panel.astro el armazón del panel
estilos/                los estilos (SCSS)
migrations/             las tablas de D1
bin/                    los comandos de npm run
campanas/               la campaña de ejemplo
pruebas/                npm test y npm run test:e2e
docs/                   despliegue, configuración y formato de las campañas
```

## Licencia

[PolyForm Noncommercial 1.0.0](LICENSE). Puedes usarlo y adaptarlo para tu propia prospección, sin fines comerciales: no puedes revenderlo ni ofrecerlo como servicio a terceros. Para un uso comercial, escríbele a [16 Ball Creations](https://16ballcreations.com).
