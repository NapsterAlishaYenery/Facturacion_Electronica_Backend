-- ============================================================
-- 024_create_dgii_tokens.sql
-- Cache de tokens JWT de la DGII por empresa.
-- Un token por empresa (UNIQUE company_id) → upsert al refrescar.
-- ============================================================

CREATE TABLE IF NOT EXISTS dgii_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id UUID NOT NULL UNIQUE REFERENCES companies(id) ON DELETE CASCADE,
    token TEXT NOT NULL,
    issued_at  TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    raw_response JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dgii_tokens_expires_at ON dgii_tokens (expires_at);

COMMENT ON TABLE dgii_tokens IS
    'Último token JWT DGII válido por empresa. Se upsertea al refrescar; historial en audit_logs si se necesita.';
COMMENT ON COLUMN dgii_tokens.token        IS 'JWT Bearer tal cual lo devuelve DGII';
COMMENT ON COLUMN dgii_tokens.issued_at    IS 'Campo "expedido" de la respuesta DGII';
COMMENT ON COLUMN dgii_tokens.expires_at   IS 'Campo "expira" de la respuesta DGII (ISO 8601 con Z)';
COMMENT ON COLUMN dgii_tokens.raw_response IS 'Respuesta completa de DGII (expedido/expira + extras) para debugging';