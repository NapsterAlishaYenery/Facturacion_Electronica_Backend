-- ============================================================
-- 023_create_inbound_ecf_documents.sql
-- Módulo: Aprobación Comercial (ACECF)
-- Guarda los e-CF entrantes que la empresa debe aprobar o rechazar,
-- el XML original, el ACECF generado (sin firmar y firmado), y el
-- estado del envío a DGII.
-- ============================================================

CREATE TABLE IF NOT EXISTS inbound_ecf_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,

    -- Datos extraídos del e-CF entrante
    rnc_emisor     VARCHAR(15)  NOT NULL,
    encf           VARCHAR(20)  NOT NULL,
    tipo_ecf       VARCHAR(2)   NOT NULL,
    fecha_emision  DATE         NOT NULL,
    monto_total    DECIMAL(18,2) NOT NULL,
    rnc_comprador  VARCHAR(15)  NOT NULL,

    -- XML original y ACECF
    xml_content               TEXT        NOT NULL,
    acecf_xml_content         TEXT,
    acecf_xml_signed          TEXT,
    acecf_estado              INTEGER,
    acecf_detalle_rechazo     VARCHAR(250),
    acecf_fecha_hora          TIMESTAMPTZ,

    -- Estado del flujo DGII
    status         VARCHAR(20) NOT NULL DEFAULT 'pending',
    track_id       VARCHAR(50),
    dgii_response  JSONB,
    send_attempts  INTEGER     NOT NULL DEFAULT 0,

    -- Timestamps
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- Constraints
    CONSTRAINT uq_inbound_ecf_document
        UNIQUE (rnc_emisor, encf, rnc_comprador),
    CONSTRAINT chk_inbound_ecf_status
        CHECK (status IN ('pending','approved','rejected','sent','failed')),
    CONSTRAINT chk_inbound_ecf_tipo
        CHECK (tipo_ecf IN ('31','33','34','44','45')),
    CONSTRAINT chk_inbound_ecf_estado
        CHECK (acecf_estado IS NULL OR acecf_estado IN (1, 2)),
    -- Si rechazado, el motivo es obligatorio (acecf_estado IS DISTINCT FROM 2
    -- cubre el caso NULL: pendiente pasa el CHECK)
    CONSTRAINT chk_inbound_ecf_motivo_rechazo
        CHECK (acecf_estado IS DISTINCT FROM 2 OR acecf_detalle_rechazo IS NOT NULL)
);

-- ============================================================
-- Índices
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_inbound_ecf_company_id     ON inbound_ecf_documents (company_id);
CREATE INDEX IF NOT EXISTS idx_inbound_ecf_encf          ON inbound_ecf_documents (encf);
CREATE INDEX IF NOT EXISTS idx_inbound_ecf_status        ON inbound_ecf_documents (status);
CREATE INDEX IF NOT EXISTS idx_inbound_ecf_rnc_emisor    ON inbound_ecf_documents (rnc_emisor);
CREATE INDEX IF NOT EXISTS idx_inbound_ecf_rnc_comprador ON inbound_ecf_documents (rnc_comprador);

-- ============================================================
-- Comentarios (documentación viva)
-- ============================================================
COMMENT ON TABLE inbound_ecf_documents IS
    'e-CF entrantes que la empresa debe aprobar/rechazar (ACECF). Guarda XML original + ACECF generado/firmado + estado del envío a DGII.';

COMMENT ON COLUMN inbound_ecf_documents.company_id         IS 'Empresa receptora (debe coincidir con companies.rnc)';
COMMENT ON COLUMN inbound_ecf_documents.rnc_emisor         IS 'RNC del emisor del e-CF';
COMMENT ON COLUMN inbound_ecf_documents.encf               IS 'e-NCF del e-CF entrante (9, 11 o 13 chars alfanuméricos)';
COMMENT ON COLUMN inbound_ecf_documents.tipo_ecf           IS 'Tipo e-CF: 31, 33, 34, 44 o 45 (solo estos son aprobables)';
COMMENT ON COLUMN inbound_ecf_documents.monto_total        IS 'MontoTotal del e-CF en DOP (2 decimales, sin reformatear)';
COMMENT ON COLUMN inbound_ecf_documents.xml_content        IS 'XML original byte-a-byte (auditoría)';
COMMENT ON COLUMN inbound_ecf_documents.acecf_xml_content  IS 'ACECF generado, SIN firmar (pre-firma)';
COMMENT ON COLUMN inbound_ecf_documents.acecf_xml_signed   IS 'ACECF firmado (listo para DGII)';
COMMENT ON COLUMN inbound_ecf_documents.acecf_estado       IS 'Decisión: 1=Aceptado, 2=Rechazado, NULL=pendiente';
COMMENT ON COLUMN inbound_ecf_documents.acecf_detalle_rechazo IS 'Motivo del rechazo (obligatorio si acecf_estado=2)';
COMMENT ON COLUMN inbound_ecf_documents.acecf_fecha_hora   IS 'Timestamp exacto de la decisión (RD)';
COMMENT ON COLUMN inbound_ecf_documents.status             IS 'pending → approved|rejected → sent|failed';
COMMENT ON COLUMN inbound_ecf_documents.track_id           IS 'trackId devuelto por DGII';
COMMENT ON COLUMN inbound_ecf_documents.dgii_response      IS 'Última respuesta completa de DGII. Historial en audit_logs.';
COMMENT ON COLUMN inbound_ecf_documents.send_attempts      IS 'Contador de intentos de envío (para reintentos/backoff)';