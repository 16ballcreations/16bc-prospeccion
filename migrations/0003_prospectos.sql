-- 0003 — la prospección: campañas, prospectos, lo que pasó con cada uno (la
-- línea de tiempo) y los recursos de cada campaña.
--
--   - El prospecto tiene id numérico; la clave estable de la investigación es
--     (campana, codigo), que es lo que usa `cargar-prospectos` para no duplicar.
--   - Etapas, niveles, canales y rubros los pone la configuración
--     (`prospectos.etapas`, `prospectos.niveles`… en astro.config.mjs): sin
--     CHECK que los enumere, los valida el código. Cambiar la lista no exige
--     migración.
--   - El nivel tiene dos columnas: el de la investigación (la pone la carga)
--     y el elegido a mano en el panel, que manda y que recargar nunca toca.
--   - `version` para el cerrojo: dos pestañas no se pisan.

CREATE TABLE IF NOT EXISTS campanas (
  id          TEXT    PRIMARY KEY,                 -- slug estable: 'centro-2026-12'
  nombre      TEXT    NOT NULL,                    -- lo que ve la dueña: 'Centro · dic 2026'
  -- El punto de partida de las visitas: el mapa lo marca. Opcional.
  lugar       TEXT,
  origen_lat  REAL,
  origen_lng  REAL,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS prospectos (
  id                       INTEGER PRIMARY KEY AUTOINCREMENT,
  campana                  TEXT    NOT NULL REFERENCES campanas (id) ON DELETE RESTRICT,
  codigo                   TEXT    NOT NULL,     -- el código dentro de la campaña: 'P001', o 'N001' si se agregó a mano
  negocio                  TEXT    NOT NULL,
  categoria                TEXT,
  rubro                    TEXT,                 -- id de `prospectos.rubros`; NULL = sin rubro
  barrio                   TEXT,
  direccion                TEXT,
  dir_fuente               TEXT,                 -- de dónde salió la dirección
  distancia_km             REAL,
  -- El nivel: un id de `prospectos.niveles`.
  nivel_investigacion  INTEGER,              -- la que trae la carga
  nivel                INTEGER,              -- el elegido a mano: manda; NULL = el de la investigación
  puntaje                  REAL,
  puesto                   INTEGER,              -- el orden de la investigación dentro de la campaña
  estado_redes             TEXT,
  canal                    TEXT,                 -- por dónde escribirle primero (una etiqueta de `prospectos.canales`)
  enlace                   TEXT,                 -- el enlace del chat
  respaldo                 TEXT,                 -- otro canal, si el primero no responde
  instagram                TEXT,
  facebook                 TEXT,
  tiktok                   TEXT,
  web                      TEXT,
  telefono                 TEXT,
  correo                   TEXT,
  correo_fuente            TEXT,
  gancho                   TEXT,                 -- lo que vimos: con qué se abre la conversación
  mensaje                  TEXT,                 -- el primer mensaje, listo para copiar
  nota                     TEXT,                 -- la nota de la verificación
  investigacion            TEXT    NOT NULL DEFAULT '{}',   -- JSON: lo demás de la investigación, entero
  etapa                    TEXT    NOT NULL,     -- id de `prospectos.etapas`
  proxima_accion           TEXT,
  proxima_fecha            TEXT    CHECK (proxima_fecha IS NULL OR (length(proxima_fecha) = 10 AND proxima_fecha GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]')),
  -- Dónde está en el mapa, y con qué certeza: 'exacta', 'aproximada', 'manual'…
  lat                      REAL,
  lng                      REAL,
  geo                      TEXT,
  -- Lo editado a mano gana a la investigación al recargar la campaña.
  mensaje_editado          INTEGER NOT NULL DEFAULT 0 CHECK (mensaje_editado IN (0, 1)),
  contacto_editado         INTEGER NOT NULL DEFAULT 0 CHECK (contacto_editado IN (0, 1)),
  notas_editadas           INTEGER NOT NULL DEFAULT 0 CHECK (notas_editadas IN (0, 1)),
  version                  INTEGER NOT NULL DEFAULT 1,
  created_at               TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at               TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (campana, codigo)
);
CREATE INDEX IF NOT EXISTS prospectos_por_puesto ON prospectos (campana, puesto);
CREATE INDEX IF NOT EXISTS prospectos_por_etapa ON prospectos (etapa, proxima_fecha);
CREATE INDEX IF NOT EXISTS prospectos_por_rubro ON prospectos (rubro, campana);

-- Lo que pasó con cada prospecto, lo más nuevo primero en el panel: mensajes,
-- respuestas, visitas, llamadas, notas y cada cambio de etapa. `datos` lleva
-- los campos de una llamada (agendada o registrada) como JSON.
CREATE TABLE IF NOT EXISTS prospecto_eventos (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  prospecto_id  INTEGER NOT NULL REFERENCES prospectos (id) ON DELETE CASCADE,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  tipo          TEXT    NOT NULL CHECK (tipo IN ('mensaje', 'respuesta', 'visita', 'reunion', 'nota', 'etapa')),
  texto         TEXT    NOT NULL,
  datos         TEXT
);
CREATE INDEX IF NOT EXISTS prospecto_eventos_por_prospecto ON prospecto_eventos (prospecto_id, created_at DESC, id DESC);

-- Los documentos de una campaña (el guion, las notas de campo, el método), en
-- Markdown. `campana` NULL = de todas.
CREATE TABLE IF NOT EXISTS recursos (
  slug        TEXT    PRIMARY KEY,
  campana     TEXT    REFERENCES campanas (id) ON DELETE SET NULL,
  titulo      TEXT    NOT NULL,
  cuerpo      TEXT    NOT NULL DEFAULT '',
  version     INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
