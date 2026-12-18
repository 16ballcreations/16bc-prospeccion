# Montar el panel de prospección en Cloudflare, de cero

Esta guía deja funcionando este repositorio tal cual: un sitio Astro cuyo único contenido es el panel de prospección en `/admin`, publicado como Worker de Cloudflare con una base D1. Todo cabe en el plan gratis de Cloudflare y no hace falta registrar un medio de pago.

Está escrita para que la siga una persona o un agente de IA sin contexto previo. Los pasos van en orden y cada uno dice qué debe salir. Donde PowerShell y bash difieren, van los dos.

**Lo que se verificó y cómo.** Los pasos 1, 2, 3, 5 (en local), 6, 7 y 11 se corrieron tal cual en diciembre de 2026 (Windows 11, Node 24.19, npm 11, wrangler 4.173, Astro 7.5, adaptador 14.4), con D1 local (`--local`) y el Worker compilado corriendo con `wrangler dev`; `npm test` y `npm run test:e2e` cubren lo mismo. Los pasos contra la cuenta (`--remote`, `wrangler d1 create`, `deploy`, `secret put`, el dominio) son los mismos comandos sin `--local`, pero **no** se corrieron contra una cuenta real: están marcados con ⚠ donde el resultado puede variar.

> **Si eres un agente de IA:** pide confirmación a la persona antes de cada paso marcado con ⚠ (tocan su cuenta de Cloudflare). Nunca imprimas, guardes en un archivo versionado ni repitas en el chat la clave del panel.

## Lo que se reemplaza

| Marcador | Qué es | En este repo |
|---|---|---|
| `<NOMBRE_WORKER>` | El nombre del Worker (`name` en `wrangler.jsonc`). Minúsculas y guiones. | `prospeccion` |
| `<NOMBRE_BD>` | El nombre de la base D1 (`database_name`). | `prospeccion` |
| `<ID_BD>` | El id que devuelve `wrangler d1 create`. | `3f1c…-…` |
| `<DOMINIO>` | El dominio propio, si hay. | `prospeccion.midominio.com` |
| `<CUENTA>` | El subdominio de workers.dev de la cuenta. | `mi-cuenta` |

Si cambias `<NOMBRE_WORKER>` o `<NOMBRE_BD>`, cámbialos en `wrangler.jsonc` y en los scripts `migrar:local` y `migrar:remoto` de `package.json`. El binding se llama siempre `DB`.

## 0. Requisitos

1. **Node ≥ 22.23.4** (Astro 7 no arranca con menos). Se recomienda 24.22.1 (está en `.node-version`).

   ```powershell
   node -v
   ```

   Debe decir `v22.23.4` o mayor. Si no, instálalo (nodejs.org, o `fnm install 24.22.1`).
2. **Una cuenta de Cloudflare** (la gratis basta). Workers y D1 no piden medio de pago.
3. **Git** para clonar el repositorio.

## 1. Clonar e instalar

```powershell
git clone https://github.com/16ballcreations/16bc-prospeccion.git prospeccion
cd prospeccion
npm ci
```

`npm ci` debe terminar sin `npm error`. Con npm 11 salen avisos `allow-scripts` sobre `esbuild`, `workerd` y otros: no impiden nada (el build, wrangler y las pruebas funcionan igual).

Comprueba que todo está en orden antes de tocar nada:

```powershell
npm test
```

Debe terminar con `N/N comprobaciones pasan en 8 ficheros.` (sin `FALLAN`).

Abre la sesión de wrangler (una vez por máquina) ⚠:

```powershell
npx wrangler login
npx wrangler whoami
```

`whoami` debe mostrar el correo y el id de la cuenta. Si hay varias cuentas, anota el id de la que se va a usar (ver [Errores comunes](#errores-comunes)).

## 2. Personalizar

Edita `astro.config.mjs`:

- `DOMINIO`: por ahora déjalo; se cambia en el paso 8 cuando sepas la dirección.
- `marca.nombre` y `marca.acento`: el nombre que se ve en el panel y el color de los botones.
- `marca.soporte` (opcional): un WhatsApp con indicativo para el enlace de ayuda del pie.
- `prospectos`: tus niveles, rubros, ofertas y la ciudad del mapa. Todo es opcional.

La lista completa de opciones está en [configuracion.md](configuracion.md).

## 3. La base y la clave en local

Aplica las migraciones a la base local:

```powershell
npm run migrar:local
```

Debe terminar con una tabla de cuatro filas (`0001_sesiones.sql`, `0002_auditoria.sql`, `0003_prospectos.sql`, `0004_campanas_version.sql`), todas ✅. Si pregunta «Ok to proceed?», responde `y`.

Genera la clave del panel y su hash:

```powershell
npm run hash-clave
```

Imprime una clave al azar (**se muestra una sola vez**: guárdala en un gestor de claves) y debajo el hash `pbkdf2$sha256$100000$…`. Crea `.dev.vars` en la raíz, con el hash **entre comillas simples** (wrangler expande los `$`):

```
ADMIN_CLAVE_HASH='pbkdf2$sha256$100000$…$…'
```

`.dev.vars` es solo para local y no se versiona (está en `.gitignore`).

> **Agente de IA:** no leas la clave en voz alta ni la copies al chat. Pídele a la persona que corra `npm run hash-clave` ella misma, guarde la clave y cree `.dev.vars` con el hash; o, si la persona te lo pide, guarda la salida en un archivo temporal fuera del repositorio y dile dónde está para que la mueva a su gestor de claves y lo borre.

## 4. Crear la base en Cloudflare ⚠

```powershell
npx wrangler d1 create prospeccion
```

Imprime un bloque con `"database_id": "…"`. Copia ese id en `wrangler.jsonc`, en lugar de `00000000-0000-0000-0000-000000000000`. Si pregunta si quieres que lo añada él a la configuración, responde que no: ya está el binding `DB`.

Aplica las migraciones a la base remota:

```powershell
npm run migrar:remoto
```

Las mismas tres filas ✅.

## 5. La primera campaña

Una campaña es un JSON con la investigación de una zona. El formato completo está en [campanas.md](campanas.md). Hay una de ejemplo, inventada, en `campanas/ejemplo.json`; para la tuya, cópiala con otro nombre y cámbiala.

Conviértela a SQL:

```powershell
npm run cargar-prospectos -- campanas/ejemplo.json --salida tmp/ejemplo.sql
```

Debe decir `4 prospectos y 2 recursos de «Barrio Ejemplo · dic 2026» → …tmp\ejemplo.sql`. El comando no toca ninguna base: el SQL se puede revisar antes.

Cárgalo en local:

```powershell
npx wrangler d1 execute prospeccion --local --persist-to .wrangler/state --file tmp/ejemplo.sql
```

y en remoto ⚠ (no subas la de ejemplo a producción si no la quieres ver allí):

```powershell
npx wrangler d1 execute prospeccion --remote --file tmp/mi-campana.sql
```

Cada uno debe terminar con `"success": true`. Se puede volver a cargar la misma campaña (con datos nuevos) cuantas veces haga falta: no pisa lo trabajado en el panel.

## 6. Compilar

```powershell
npm run build
```

Debe terminar con:

```
OK    no hay ningún HTML de /admin entre los ficheros estáticos
OK    existe dist/server/wrangler.json

La puerta del panel está garantizada.
```

## 7. Probar en local (recomendado)

Con el Worker compilado (en otra terminal, porque se queda en primer plano):

```powershell
npm run local
```

Es `wrangler dev --config dist/server/wrangler.json --persist-to .wrangler/state --port 8799`. `--persist-to .wrangler/state` hace que use la misma base local de los pasos 3 y 5; sin él, la busca junto a `dist/server/` y la encuentra vacía. Cuando diga `Ready on http://127.0.0.1:8799`, abre `http://localhost:8799/admin` y entra con la clave del paso 3.

Para desarrollar con recarga: `npm run dev` (`http://localhost:4321/admin`).

La prueba de punta a punta automática (usa su propia base temporal y una clave de usar y tirar; no toca `.wrangler/state`):

```powershell
npm run build
npm run test:e2e
```

## 8. Publicar ⚠

```powershell
npm run deploy
```

Compila, verifica la puerta y publica. Al final wrangler imprime la dirección: `https://prospeccion.<CUENTA>.workers.dev`. El adaptador de Astro declara un KV `SESSION`; wrangler 4 lo crea solo en el primer `deploy` (si pregunta, acepta). El panel no lo usa, pero el adaptador lo pide.

Pon esa dirección (sin `https://`) en `DOMINIO` de `astro.config.mjs` y vuelve a publicar con `npm run deploy`.

## 9. La clave en Cloudflare ⚠

El panel publicado responde **503** hasta que tiene su clave: falla cerrado. Pon el secreto en el Worker ya publicado:

```powershell
npm run poner-clave -- prospeccion --produccion
```

Pide la clave dos veces, oculta (la del paso 3 u otra), calcula el hash y se lo da a `wrangler secret put ADMIN_CLAVE_HASH` por la entrada estándar: no se copia ni se pega nada. `--produccion` es obligatorio para un Worker cuyo nombre no acaba en `-dev` o `-pruebas`. Con `--generar` inventa una clave de 24 caracteres y la enseña una vez.

> **Agente de IA:** este comando pide la clave en la terminal. Que la escriba la persona; tú no la escribas ni la pidas por el chat.

A mano, en vez de lo anterior: `npm run hash-clave` y luego `npx wrangler secret put ADMIN_CLAVE_HASH`, pegando el hash sin espacios.

El secreto vale al instante, sin volver a publicar.

## 10. Dominio propio (opcional) ⚠

Con el dominio ya en Cloudflare (su DNS gestionado por Cloudflare), descomenta `routes` en `wrangler.jsonc`:

```jsonc
,"routes": [{ "pattern": "<DOMINIO>", "custom_domain": true }]
```

pon el mismo `<DOMINIO>` en `DOMINIO` de `astro.config.mjs` y publica otra vez con `npm run deploy`. Wrangler crea el registro DNS y el certificado. Para quedarse en workers.dev no hace falta nada.

## 11. Comprobar que funciona

Con `<BASE>` = `http://localhost:8799` (local) o la dirección publicada:

| Abrir | Debe salir |
|---|---|
| `<BASE>/admin` sin sesión | 303 a `/admin/entrar?volver=%2Fadmin` |
| `<BASE>/admin/entrar` | 200, el formulario «Clave» con el nombre de `marca.nombre` |
| Entrar con la clave | 303 a `/admin` y una cookie `panel_sesion` (HttpOnly, Secure, SameSite=Strict, Path=/admin) |
| `<BASE>/admin` | 200. En el menú: **Inicio**, **Prospectos**, **Campañas**, **Activar mapa** y **Recursos**, con «+ Nuevo prospecto» y «Descargar en Excel» a la derecha; las tarjetas «Prospectos para hoy» y «Llamadas por registrar» |
| `<BASE>/admin/prospectos` | 200, la campaña con sus prospectos y las etapas (Por contactar…) |
| `<BASE>/admin/prospectos/campanas` | 200, las campañas con «Editar» y «Borrar la campaña» |
| `<BASE>/admin/prospectos/mapa` | 200, «El mapa está apagado» con el botón «Activar mapa»; al activarlo, el mapa con los puntos (necesita internet: Leaflet y OpenStreetMap) |
| `<BASE>/admin/prospectos/recursos` | 200, el guion |
| `<BASE>/admin/prospectos/nuevo` | 200, el formulario para agregar uno |
| `<BASE>/admin/prospectos/embudo.csv` («Descargar en Excel») | 200, `text/csv; charset=utf-8`, se descarga |
| En una ficha, «Ya lo envié» | Vuelve a la ficha con «Primer mensaje enviado: el seguimiento queda agendado.» |

Desde la terminal (bash; en PowerShell usa `curl.exe` en vez de `curl`):

```bash
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" <BASE>/admin
# 303 <BASE>/admin/entrar?volver=%2Fadmin
curl -s -o /dev/null -w "%{http_code}\n" <BASE>/admin/entrar
# 200
```

## Actualizar

Cuando haya cambios en este repositorio:

```powershell
git pull
npm ci
npm test
npm run migrar:local
npm run migrar:remoto   # ⚠
npm run deploy          # ⚠
```

`migrar:*` solo aplica las migraciones que falten. Repite la tabla de [Comprobar que funciona](#11-comprobar-que-funciona).

Si algo sale mal: vuelve al commit anterior (`git checkout <commit>`), `npm ci` y `npm run deploy`. Una migración ya aplicada no se deshace sola; las de este proyecto solo añaden tablas o columnas, así que la versión anterior sigue funcionando con ellas.

## Errores comunes

| Síntoma | Causa | Arreglo |
|---|---|---|
| `npm error notarget No matching version found for …` | La caché de npm tiene metadatos viejos (pasa con `--prefer-offline`) | `npm ci` sin `--prefer-offline`; si persiste, `npm cache verify`. |
| Astro: `Node.js v… is not supported` | Node < 22.23.4 | Instala 24.22.1; en Workers Builds, `.node-version` o la variable `NODE_VERSION`. |
| `[panel-prospeccion] \`prospectos.xxx\` no existe` al compilar | Una opción mal escrita (por ejemplo `bolas`) | Corrígela: las opciones están en [configuracion.md](configuracion.md). |
| `More than one account available` | La sesión de wrangler ve varias cuentas | `$env:CLOUDFLARE_ACCOUNT_ID = "<id>"` (PowerShell) o `export CLOUDFLARE_ACCOUNT_ID=<id>` (bash), o `"account_id": "<id>"` en `wrangler.jsonc`. |
| `d1 execute --remote` o el panel: `no such table: prospectos` | Faltan las migraciones en esa base | `npm run migrar:remoto` (o `migrar:local`). |
| `Couldn't find a D1 DB with the name or binding 'prospeccion'` | `database_name` de `wrangler.jsonc` distinto del creado, o falta el `database_id` | Que coincidan; `npx wrangler d1 list` muestra nombre e id. |
| El panel publicado responde 503 | Falta el secreto `ADMIN_CLAVE_HASH` | Paso 9. `npx wrangler secret list` debe mostrarlo. |
| «Esa clave no es» con la clave buena | El hash se pegó con espacios o comillas, o en `.dev.vars` va sin comillas simples | Usa `poner-clave` (no se pega nada). En `.dev.vars`: `ADMIN_CLAVE_HASH='…'`, y vuelve a correr `npm run build` (el build copia `.dev.vars` junto al Worker compilado). |
| «Demasiados intentos» | 10 fallos en 15 minutos desde esa IP | Espera 15 minutos. En local: `npx wrangler d1 execute prospeccion --local --persist-to .wrangler/state --command "DELETE FROM intentos"`. |
| En local la lista sale vacía con `wrangler dev` | Falta `--persist-to .wrangler/state`: usa otra base local | Usa `npm run local` (ya lo lleva). |
| `verificar-puerta` falla tras el build | Una página del panel salió como HTML estático | No pongas páginas propias en `src/pages/admin/`; las del panel van en `src/rutas/` y se registran en `integracion/rutas.mjs`, con `export const prerender = false`. |
| La lista dice «Todavía no hay prospectos» en producción | La campaña se cargó solo en `--local` | `npx wrangler d1 execute prospeccion --remote --file tmp/mi-campana.sql`. |
| No se ve el mapa ni en la ficha ni en «Mapa» | Empieza apagado en cada navegador | «Activar mapa» en el menú. |
| El mapa sale gris con «El mapa no cargó» | Sin internet, o un bloqueador corta unpkg.com / openstreetmap.org | El resto de la ficha funciona igual; permite esos dominios. Sin mapa del todo: `prospectos: { mapa: false }`. |
| `cargar-prospectos`: `prospecto 3 (P003): falta \`negocio\`` (u otro) | El JSON no cumple el formato | El mensaje dice qué prospecto y qué campo; corrige el JSON y repite. |
