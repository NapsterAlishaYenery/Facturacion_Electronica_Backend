// ============================================================
// Facade del módulo DGII
// Este es el ÚNICO archivo que otros módulos importan.
// Los servicios internos son privados de este módulo.
// ============================================================

const auth = require('./dgii-auth.service');
const acecf = require('./dgii-acecf.service');
const invoice = require('./dgii-invoice.service');
const rfce = require('./dgii-rfce.service');

module.exports = {
    // Auth / tokens
    getValidToken: auth.getValidToken,
    forceRefreshToken: auth.forceRefresh,
    invalidateToken: auth.invalidateToken,
    getAuthStatus: auth.getStatus,

    // e-CF
    sendEcf: invoice.sendEcf,
    getEcfStatus: invoice.getEcfStatus,
    shouldUseRfce: invoice.shouldUseRfce,

    // RFCE
    sendRfce: rfce.sendRfce,

    // ACECF
    sendACECF: acecf.sendACECF,
    getACECFStatus: acecf.getACECFStatus
};