-- 0004 — las campañas se editan y se borran desde el panel: llevan `version`
-- para el cerrojo, como los prospectos y los recursos (dos pestañas no se pisan).

ALTER TABLE campanas ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

-- Editada a mano en el panel (nombre, lugar o punto de partida): recargar la
-- campaña desde su JSON ya no pisa esos campos, como pasa con los prospectos.
ALTER TABLE campanas ADD COLUMN editada INTEGER NOT NULL DEFAULT 0 CHECK (editada IN (0, 1));
