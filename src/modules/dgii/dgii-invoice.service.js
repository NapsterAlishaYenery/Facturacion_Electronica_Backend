// ============================================================
// Operaciones DGII sobre e-CF (Facturas Electrónicas)
// Solo se envían al endpoint de Recepción las facturas que
// NO son tipo 32 < 250K (esas van por RFCE).
// ============================================================

const { callDgii, buildXmlForm } = require('./dgii-http.client');
const { DGII_PATHS, DGII_ERROR_CODES, getDgiiEndpoints } = require('./dgii.constants');
const { AppError } = require('../../shared/middlewares/error.middleware');

/**
 * Determina si una factura debe enviarse por RFCE en vez de e-CF.
 * Regla DGII: tipo 32 con total < RD$250,000 → RFCE.
 */
function shouldUseRfce(invoice) {
    return invoice.type === '32' && Number(invoice.total) < 250000;
}

/**
 * Envía el e-CF firmado a DGII.
 * @param {Company} company
 * @param {string} ecfXmlSigned - XML firmado (invoices.xml_signed)
 * @param {string} filename - Nombre del archivo (ej: {RNC}{NCF}.xml)
 * @returns {Promise<object>} respuesta de DGII (contiene trackId)
 */
async function sendEcf(company, ecfXmlSigned, filename = 'ecf.xml') {
    if (!ecfXmlSigned || typeof ecfXmlSigned !== 'string') {
        throw new AppError('ecfXmlSigned is required', 400, 'ECF_REQUIRED');
    }

    const endpoints = getDgiiEndpoints(company);
    const url = `${endpoints.reception}${DGII_PATHS.facturasElectronicas}`;

    try {
        const form = buildXmlForm(ecfXmlSigned, filename);
        const resp = await callDgii(company, url, { method: 'POST', body: form });

        if (!resp.data || !resp.data.trackId) {
            throw new AppError(
                `DGII no devolvió trackId: ${JSON.stringify(resp.data).slice(0, 500)}`,
                502,
                'DGII_NO_TRACKID'
            );
        }
        return resp.data;
    } catch (err) {
        if (err instanceof AppError) throw err;
        throw new AppError(
            `DGII sendEcf failed: ${err.message}`,
            err.statusCode || 502,
            DGII_ERROR_CODES.HTTP_FAILED
        );
    }
}

/**
 * Consulta el estado de un e-CF por trackId.
 */
async function getEcfStatus(company, trackId) {
    if (!trackId) {
        throw new AppError('trackId is required', 400, 'TRACK_ID_REQUIRED');
    }

    const endpoints = getDgiiEndpoints(company);
    const url = `${endpoints.consultas}${DGII_PATHS.consultasEstado}?trackId=${encodeURIComponent(trackId)}`;

    try {
        const resp = await callDgii(company, url, { method: 'GET' });
        return resp.data;
    } catch (err) {
        throw new AppError(
            `DGII getEcfStatus failed: ${err.message}`,
            err.statusCode || 502,
            DGII_ERROR_CODES.HTTP_FAILED
        );
    }
}

module.exports = {
    sendEcf,
    getEcfStatus,
    shouldUseRfce
};