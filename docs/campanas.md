# Las campañas

Una campaña es un JSON con la investigación de una zona: los negocios, cómo escribirles y los documentos de apoyo (guiones, notas). Llega de donde la hagas (una hoja de cálculo, un script, otra IA) y se carga en la base con `cargar-prospectos`.

Hay un ejemplo completo, inventado, en [`campanas/ejemplo.json`](../campanas/ejemplo.json), con su guion en `campanas/guion-ejemplo.md`. Tus campañas reales no se versionan: `.gitignore` deja fuera todo `campanas/` salvo el ejemplo, porque tienen datos de terceros.

## El formato

```json
{
  "formato": 1,
  "campana": { "id": "centro-2026-12", "nombre": "Centro · dic 2026", "lugar": "Parque principal", "origen": { "lat": 4.6097, "lng": -74.0817 } },
  "prospectos": [
    {
      "codigo": "P001",
      "negocio": "Panadería de Ejemplo",
      "categoria": "Panadería y cafetería",
      "nivel": 1,
      "puesto": 1,
      "canal": "WhatsApp",
      "enlace": "https://wa.me/570000000000",
      "gancho": "El letrero y el perfil usan nombres distintos.",
      "mensaje": "Hola, soy [tu nombre]…",
      "lat": 4.6101, "lng": -74.0822, "geo": "exacta"
    }
  ],
  "recursos": [{ "slug": "guion", "titulo": "Guion de la llamada", "archivo": "guion.md" }]
}
```

- **`campana`**: `id` en minúsculas con guiones (obligatorio), `nombre`, `lugar` y `origen` `{ lat, lng }` (el punto de partida del mapa). Puede ser solo el id como texto.
- **Cada prospecto**: `codigo` (único en la campaña: es la llave al recargar) y `negocio` son obligatorios. Lo demás es opcional:
  - `nivel`: uno de los ids de `prospectos.niveles`;
  - `categoria`, `rubro`, `barrio`, `direccion`, `dir_fuente`, `distancia_km`, `puntaje`, `puesto` (el orden en la lista);
  - `estado_redes`, `canal`, `enlace`, `respaldo`, `instagram`, `facebook`, `tiktok`, `web`, `telefono`, `correo`, `correo_fuente`;
  - `gancho`, `mensaje` (el primer mensaje), `nota`;
  - `lat` y `lng` (juntos) y `geo` (`exacta` o `aproximada`; con borde punteado en el mapa);
  - `investigacion`: un objeto libre; si trae `perfiles: [{ red, url, nota }]`, la ficha los lista;
  - `descartar: true`: nace en la etapa `descartado`.
- **`recursos`**: `slug`, `titulo` y `cuerpo` (Markdown) o `archivo` (ruta a un .md, relativa al JSON). Con `general: true` no queda atado a la campaña.
- **Alias:** `bola` y una `prioridad` numérica se leen como `nivel`, `code` como `codigo` y `lon` como `lng`. El nombre documentado es `nivel`.

## Cargarla

```powershell
npm run cargar-prospectos -- campanas/centro.json --salida tmp/prospectos-centro.sql
npx wrangler d1 execute prospeccion --local --persist-to .wrangler/state --file tmp/prospectos-centro.sql
npx wrangler d1 execute prospeccion --remote --file tmp/prospectos-centro.sql
```

El comando no toca la base: escribe el SQL para revisarlo, y el mismo fichero vale para `--local` y `--remote`. Sin `--salida` lo deja en `tmp/prospectos-<id>.sql`. Si cambiaste los ids de las etapas `inicio` o `descartado`, pásalos con `--etapa-inicial` y `--etapa-descartado`.

**Recargar no pisa el panel.** La misma campaña se puede cargar cuantas veces haga falta: refresca la investigación de cada prospecto (por `campana` + `codigo`), agrega los nuevos y nunca toca lo trabajado en el panel:

- la etapa, el próximo paso, el historial y el nivel elegido a mano;
- el punto marcado a mano en el mapa;
- el nombre y el lugar de la campaña si se editaron en Prospectos → Campañas (el punto de partida, `origen`, siempre sale del JSON);
- el primer mensaje, el contacto o las notas que se editaron en el panel;
- `descartar` solo descarta a uno que sigue en la etapa inicial.

Un prospecto que sale del JSON no se borra; para quitarlo, bórralo desde su ficha. Al revés, un prospecto o una campaña que borraste en el panel vuelve a aparecer si recargas un JSON que todavía lo trae (sin lo trabajado): quítalo también del JSON. Un documento largo se parte en trozos (D1 rechaza sentencias de más de 100 KB).
