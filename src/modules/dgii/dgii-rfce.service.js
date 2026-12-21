// ============================================================
// Operaciones DGII sobre RFCE (Resumen de Factura de Consumo)
// Se envían al host fc.dgii.gov.do, no al de e-CF.
// ============================================================

const { callDgii, buildXmlForm } = require('./dgii-http.client');
const { DGII_PATHS, DGII_ERROR_CODES, getDgiiEndpoints } = require('./dgii.constants');
const { AppError } = require('../../shared/middlewares/error.middleware');

/**
 * Envía el RFCE firmado a DGII.
 * @param {Company} company
 * @param {string} rfceXmlSigned - XML firmado (rfce_documents.xml_signed)
 * @param {string} filename
 * @returns {Promise<object>} respuesta de DGII (contiene trackId)
 */
async function sendRfce(company, rfceXmlSigned, filename = 'rfce.xml') {
    if (!rfceXmlSigned || typeof rfceXmlSigned !== 'string') {
        throw new AppError('rfceXmlSigned is required', 400, 'RFCE_REQUIRED');
    }

    const endpoints = getDgiiEndpoints(company);
    if (!endpoints.rfce) {
        throw new AppError(
            'RFCE endpoint not configured. Set DGII_PROD_RFCE_URL in .env',
            500,
            DGII_ERROR_CODES.ENV_NOT_CONFIGURED
        );
    }

    const url = `${endpoints.rfce}${DGII_PATHS.recepcionFC}`;

    try {
        const form = buildXmlForm(rfceXmlSigned, filename);
        const resp = await callDgii(company, url, { method: 'POST', body: form });

        // El endpoint de RFCE es SÍNCRONO: devuelve { codigo, estado, mensajes,
        // encf, secuenciaUtilizada }. NO devuelve trackId. Se retorna la respuesta
        // tal cual; el caller evalúa `codigo` (1=Aceptado, 2=Rechazado).


        return resp.data;
    } catch (err) {
        if (err instanceof AppError) throw err;
        throw new AppError(
            `DGII sendRfce failed: ${err.message}`,
            err.statusCode || 502,
            DGII_ERROR_CODES.HTTP_FAILED
        );
    }
}



module.exports = {
    sendRfce
};