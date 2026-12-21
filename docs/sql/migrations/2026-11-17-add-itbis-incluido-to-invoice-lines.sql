-- ============================================================
-- Migración: invoice_lines — flag itbis_incluido
-- Propósito: marcar si el precio unitario de la línea YA incluye
--            ITBIS (para desglosar la base correctamente).
--            Es metadata interna, NO se envía al XML de la DGII.
-- Fecha: 2026-11-17
-- ============================================================

BEGIN;

-- ============================================================
-- 1. Columna nueva
-- ============================================================
ALTER TABLE invoice_lines
  ADD COLUMN IF NOT EXISTS itbis_incluido BOOLEAN NOT NULL DEFAULT FALSE;

-- ============================================================
-- 2. Constraint (opcional, pero consistente con el resto)
--    No hay constraint real porque BOOLEAN ya restringe a true/false,
--    pero dejamos el comentario para documentación.
-- ============================================================

-- ============================================================
-- 3. Comentario de documentación viva
-- ============================================================
COMMENT ON COLUMN invoice_lines.itbis_incluido IS
  'Flag interno: TRUE si unit_price ya incluye ITBIS (se desglosa la base en lineBase). FALSE si unit_price es neto (se suma ITBIS encima). NUNCA se envía al XML de la DGII; solo se persiste para auditoría y recálculo en updates parciales.';

-- ============================================================
-- 4. Verificación
-- ============================================================
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_name = 'invoice_lines'
  AND column_name = 'itbis_incluido';

COMMIT;