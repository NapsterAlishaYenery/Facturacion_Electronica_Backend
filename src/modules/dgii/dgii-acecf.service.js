// ============================================================
// Operaciones DGII sobre ACECF (Aprobación Comercial)
// ============================================================

const { callDgii, buildXmlForm } = require('./dgii-http.client');
const { DGII_PATHS, DGII_ERROR_CODES, getDgiiEndpoints } = require('./dgii.constants');
const { AppError } = require('../../shared/middlewares/error.middleware');

// ------------------------------------------------------------
// POST /AprobacionComercial
// Envía el ACECF firmado como multipart/form-data (campo "xml")
// ------------------------------------------------------------
async function sendACECF(company, acecfXmlSigned) {
    if (!acecfXmlSigned || typeof acecfXmlSigned !== 'string') {
        throw new AppError('acecfXmlSigned is required', 400, 'ACECF_REQUIRED');
    }

    const endpoints = getDgiiEndpoints(company);
    const url = `${endpoints.acecf}${DGII_PATHS.aprobacionComercial}`;

    try {
        const form = buildXmlForm(acecfXmlSigned, 'acecf.xml');
        const resp = await callDgii(company, url, {
            method: 'POST',
            body: form
        });
        return resp.data;
    } catch (err) {
        // Re-lanzamos como AppError uniforme (el http client ya lanzó AppError,
        // pero lo reetiquetamos con código específico de ACECF para telemetría)
        throw new AppError(
            `DGII sendACECF failed: ${err.message}`,
            err.statusCode || 502,
            DGII_ERROR_CODES.SEND_ACECF_FAILED
        );
    }
}

// ------------------------------------------------------------
// GET /Consultas/Estado?trackId=...
// ------------------------------------------------------------
async function getACECFStatus(company, trackId) {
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
            `DGII getACECFStatus failed: ${err.message}`,
            err.statusCode || 502,
            DGII_ERROR_CODES.STATUS_ACECF_FAILED
        );
    }
}

module.exports = {
    sendACECF,
    getACECFStatus
};