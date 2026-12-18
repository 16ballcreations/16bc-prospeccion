# Instrucciones para agentes

Este repositorio es un proyecto Astro completo y autónomo cuyo único contenido es un panel de prospección en `/admin`, publicado como Worker de Cloudflare con una base D1. No tiene páginas públicas: `/` redirige a `/admin`. Todo el código está aquí; las únicas dependencias son paquetes públicos de npm.

## Fuente de verdad

- Pasos de montaje, verificados, con errores comunes: [docs/despliegue.md](docs/despliegue.md). Síguela en orden. Si el README y la guía difieren, manda la guía.
- Opciones de `astro.config.mjs`: [docs/configuracion.md](docs/configuracion.md).
- Formato JSON de las campañas y cómo cargarlas: [docs/campanas.md](docs/campanas.md).

## Qué está hecho ya

El proyecto está listo: `package.json`, `astro.config.mjs`, `wrangler.jsonc`, las migraciones en `migrations/` y una campaña de ejemplo inventada en `campanas/`. Empieza en el paso 1 de la guía (`npm ci` y `npm test`).

## Nombres

| Cosa | Valor en este repo |
|---|---|
| Worker | `prospeccion` (`name` en `wrangler.jsonc`) |
| Base D1 | `prospeccion` (binding `DB`) |
| Secreto de la clave | `ADMIN_CLAVE_HASH` |

El binding debe llamarse `DB`. Si cambias un nombre, cámbialo en `wrangler.jsonc` y en los scripts `migrar:local` / `migrar:remoto` de `package.json`.

## Reglas

- **Pide confirmación a la persona** antes de cada paso que toca su cuenta de Cloudflare: `wrangler login`, `wrangler d1 create`, cualquier comando con `--remote`, `deploy`, `secret put` / `poner-clave`, y el dominio.
- **Nunca imprimas ni guardes la clave del panel** en archivos versionados ni en el chat. `hash-clave` la muestra una vez: dile a la persona que la guarde en su gestor de claves. `poner-clave` la pide oculta: que la escriba la persona. `.dev.vars` no se versiona.
- **No pongas páginas propias en `src/pages/admin/`** ni quites `export const prerender = false` de nada en `src/rutas/`: `npm run build` corre `verificar-puerta` y falla si el panel queda expuesto. Una página nueva del panel va en `src/rutas/admin/` y se registra en `integracion/rutas.mjs`.
- **Los datos de prospectos no van al repo.** Las campañas reales y el SQL de `tmp/` contienen datos de terceros; `.gitignore` ya deja fuera `campanas/*` (salvo el ejemplo) y `tmp/`. No lo cambies.
- En Windows, `wrangler dev` del Worker compilado necesita `--persist-to .wrangler/state` (ya está en `npm run local`); sin él la base local sale vacía.
- Antes de dar algo por terminado: `npm test`, `npm run check` y `npm run build`; si tocaste páginas o la puerta, también `npm run test:e2e`.

## Cómo comprobar

Después de publicar (o con `npm run local`, en `http://localhost:8799`), sigue la tabla «Comprobar que funciona» de la guía: `/admin` sin sesión da 303 a `/admin/entrar`, entrar da 303 con la cookie `panel_sesion`, y `/admin`, `/admin/prospectos`, `/campanas`, `/mapa`, `/recursos`, `/nuevo` y `/embudo.csv` dan 200 (el mapa empieza apagado: `/mapa` muestra «Activar mapa»).
