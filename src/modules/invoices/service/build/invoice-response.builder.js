// ============================================================
// invoice-response.builder.js
// Construye la respuesta pública de una factura con campos
// calculados (flags por estado, permisos, tipo legible, etc.).
// ============================================================

const { ECF_TYPE_NAMES } = require('../helpers/constants');

// ------------------------------------------------------------
// Helper: construir la respuesta completa de una factura
// con campos calculados
// ------------------------------------------------------------
function buildInvoiceResponse(invoice, options = {}) {
    const { lineCount = null } = options;

    const data = typeof invoice.toJSON === 'function' ? invoice.toJSON() : invoice;

    const status = data.status;
    const type = data.type;

    // flags por tipo
    const isNota = type === '33' || type === '34';

    const response = {
        ...data,

        // Estado
        isDraft: status === 'draft',
        isSigned: status === 'signed',
        isSent: status === 'sent',
        isAccepted: status === 'accepted',
        isRejected: status === 'rejected',
        isContingency: status === 'contingency',

        // Permisos
        canEdit: status === 'draft',
        canDelete: status === 'draft',
        canBeSigned: status === 'draft',
        canBeSent: status === 'signed',
        hasTrackId: !!data.trackId,

        // Identificación por tipo
        typeName: ECF_TYPE_NAMES[type] || null,
        isNota,
        isDebitNote: type === '33',
        isCreditNote: type === '34',
        hasModificationReference: isNota && !!data.modifiedNcf,
        canEditReference: false,
        // DT39 — flag para el front
        isRfce: data.type === '32' && Number(data.total) < 250000,
        hasRfceDocument: !!data.rfce,
    };

    // lineCount solo si se pasa explícitamente (viene de un COUNT)
    if (lineCount !== null) {
        response.lineCount = lineCount;
    }

    // Ocultar xmlContent y xmlSigned en listados (son pesados)
    // Se devuelven solo en el detalle individual
    if (options.hideXml !== false) {
        delete response.xmlContent;
        delete response.xmlSigned;
    }

    return { invoice: response };
}

module.exports = { buildInvoiceResponse };