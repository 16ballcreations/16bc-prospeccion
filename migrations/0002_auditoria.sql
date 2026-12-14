-- 0002 — qué se cambió y cuándo.
--
-- `entidad` y `accion` son texto libre: los valida el código
-- (src/nucleo/auditoria.ts).
--
-- EL CERROJO USA EL `NOT NULL` DE `entidad`
-- ---------------------------------------------------------------------------
-- El cerrojo escribe `entidad = NULL` cuando el UPDATE con `version` no tocó
-- ninguna fila (otra pestaña guardó antes), y el NOT NULL deshace el batch
-- entero. NO QUITAR el NOT NULL: es lo que hace funcionar el cerrojo.
--
-- `entidad_id` es TEXT porque unas entidades tienen id numérico y otras de
-- texto. Sin FK a propósito: el historial tiene que sobrevivir a lo que
-- describe (con CASCADE se borraría justo cuando más falta hace).

CREATE TABLE IF NOT EXISTS auditoria (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  entidad     TEXT    NOT NULL,
  entidad_id  TEXT    NOT NULL,
  accion      TEXT    NOT NULL,
  antes       TEXT,                                -- JSON del estado anterior
  nota        TEXT
);
CREATE INDEX IF NOT EXISTS auditoria_por_fecha ON auditoria (created_at DESC);
CREATE INDEX IF NOT EXISTS auditoria_por_entidad ON auditoria (entidad, entidad_id, created_at DESC);
