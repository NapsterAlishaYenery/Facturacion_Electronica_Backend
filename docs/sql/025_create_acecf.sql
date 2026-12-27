CREATE TABLE IF NOT EXISTS invoice_acecf (
    id                              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id                      UUID NOT NULL,
    rnc_emisor                      VARCHAR(15) NOT NULL,
    rnc_comprador                   VARCHAR(15) NOT NULL,
    encf                            VARCHAR(20) NOT NULL,
    estado                          INTEGER NOT NULL,
    detalle_rechazo                 VARCHAR(250) NULL,
    fecha_hora_aprobacion_comercial TIMESTAMPTZ NOT NULL,
    monto_total                     DECIMAL(18, 2) NULL,
    xml_content                     TEXT NOT NULL,
    xml_signed                      TEXT NOT NULL,
    cert_fp                         VARCHAR(64) NULL,
    cert_subject                    TEXT NULL,
    created_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                      TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT fk_invoice_acecf_invoice
        FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,

    CONSTRAINT chk_invoice_acecf_estado
        CHECK (estado IN (1, 2))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_acecf_invoice_id
    ON invoice_acecf (invoice_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_acecf_encf
    ON invoice_acecf (encf);
CREATE INDEX IF NOT EXISTS idx_invoice_acecf_rnc_emisor
    ON invoice_acecf (rnc_emisor);
CREATE INDEX IF NOT EXISTS idx_invoice_acecf_rnc_comprador
    ON invoice_acecf (rnc_comprador);


	SELECT column_name, data_type FROM information_schema.columns
WHERE table_name = 'invoice_acecf' ORDER BY ordinal_position;

SELECT id, ncf, issuer_rnc, receiver_rnc, status FROM invoices
ORDER BY created_at DESC LIMIT 5;

DROP INDEX IF EXISTS uq_invoice_acecf_encf;

SELECT indexname, indexdef
FROM pg_indexes
WHERE tablename = 'invoice_acecf'
ORDER BY indexname;

-- El ACECF guardado
SELECT id, invoice_id, rnc_emisor, rnc_comprador, encf, estado,
       detalle_rechazo, monto_total,
       fecha_hora_aprobacion_comercial, cert_fp
FROM invoice_acecf
ORDER BY created_at DESC
LIMIT 3;

SELECT action, entity, entity_id, after, ip
FROM audit_logs
WHERE action = 'fe-inbound.acecf.received'
ORDER BY created_at DESC
LIMIT 3