// src/modules/fe-inbound/ecf-validator.service.js
const { extractRncFromCertInfo } = require('./xmldsig.service'); // 👇 abajo

/**
 * Verifica que el RNC del cert coincida con el RNCEmisor del XML.
 * CRÍTICO para evitar spoofing.
 */
function validateCertMatchesEmisor(certInfo, rncEmisor) {
    const certRnc = extractRncFromCertInfo(certInfo);
    if (!certRnc) {
        const e = new Error('No se pudo extraer RNC del certificado');
        e.code = 'CERT_RNC_MISSING';
        throw e;
    }
    if (certRnc !== rncEmisor) {
        const e = new Error(
            `Certificado corresponde a RNC ${certRnc}, pero XML declara RNCEmisor ${rncEmisor}`
        );
        e.code = 'CERT_RNC_MISMATCH';
        throw e;
    }
    return true;
}

/**
 * Verifica que los campos requeridos estén presentes.
 */
function validateRequiredFields(fields) {
    const missing = [];
    for (const f of ['encf', 'rncEmisor', 'rncComprador', 'tipoeCF']) {
        if (!fields[f]) missing.push(f);
    }
    if (missing.length) {
        const e = new Error(`Campos requeridos ausentes: ${missing.join(', ')}`);
        e.code = 'ECF_MISSING_FIELDS';
        e.missing = missing;
        throw e;
    }
    return true;
}

module.exports = { validateCertMatchesEmisor, validateRequiredFields }; 