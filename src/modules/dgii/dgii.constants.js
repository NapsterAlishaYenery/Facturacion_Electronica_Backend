// ============================================================
// Constantes del módulo DGII
// URLs por ambiente, endpoints, TTLs, códigos de error
// ============================================================

// ------------------------------------------------------------
// Base URLs por ambiente
// ------------------------------------------------------------
// testecf     → certificación (fase 1, actual)
// production  → se llenan por .env cuando DGII las publique
// ------------------------------------------------------------
const DGII_BASE_URLS = {
    testecf: {
        auth: process.env.DGII_TEST_AUTH_URL || 'https://ecf.dgii.gov.do/CerteCF/Autenticacion/api',
        reception: process.env.DGII_TEST_RECEPTION_URL || 'https://ecf.dgii.gov.do/CerteCF/Recepcion/api',
        consultas: process.env.DGII_TEST_CONSULTAS_URL || 'https://ecf.dgii.gov.do/CerteCF/ConsultaResultado/api',
        acecf: process.env.DGII_TEST_ACECF_URL || 'https://ecf.dgii.gov.do/CerteCF/AprobacionComercial/api',
        rfce: process.env.DGII_TEST_RFCE_URL || 'https://fc.dgii.gov.do/certecf/recepcionfc/api',
        timbre: process.env.DGII_TEST_TIMBRE_URL || 'https://ecf.dgii.gov.do/certecf/ConsultaTimbre',
        timbreFc: process.env.DGII_TEST_TIMBRE_FC_URL || 'https://fc.dgii.gov.do/certecf/ConsultaTimbreFC'
    },
    production: {
        auth: process.env.DGII_PROD_AUTH_URL || null,
        reception: process.env.DGII_PROD_RECEPTION_URL || null,
        consultas: process.env.DGII_PROD_CONSULTAS_URL || null,
        acecf: process.env.DGII_PROD_ACECF_URL || null,
        rfce: process.env.DGII_PROD_RFCE_URL || null,
        timbre: process.env.DGII_PROD_TIMBRE_URL || null,
        timbreFc: process.env.DGII_PROD_TIMBRE_FC_URL || null
    }
};
// ------------------------------------------------------------
// Paths dentro de cada base URL
// ------------------------------------------------------------
const DGII_PATHS = {
    semilla: '/Autenticacion/Semilla',
    validarSemilla: '/Autenticacion/ValidarSemilla',
    facturasElectronicas: '/FacturasElectronicas',
    consultasEstado: '/Consultas/Estado',
    aprobacionComercial: '/AprobacionComercial',
    recepcionFC: '/recepcion/ecf'
};

// ------------------------------------------------------------
// TTL / refresh
// ------------------------------------------------------------
const DGII_TOKEN_REFRESH_WINDOW_MS = 5 * 60 * 1000; // refrescar 5 min antes de expirar
const DGII_HTTP_TIMEOUT_MS = 30000;                 // timeout global de fetch
const DGII_AUTH_TIMEOUT_MS = 15000;                 // timeout para auth (más corto)

// ------------------------------------------------------------
// Códigos de error DGII → mensaje legible (ajustar cuando se
// conozcan los códigos oficiales; por ahora solo normalizamos)
// ------------------------------------------------------------
const DGII_ERROR_CODES = Object.freeze({
    AUTH_SEMILLA_FAILED: 'DGII_AUTH_SEMILLA_FAILED',
    AUTH_SIGN_FAILED: 'DGII_AUTH_SIGN_FAILED',
    AUTH_VALIDATE_FAILED: 'DGII_AUTH_VALIDATE_FAILED',
    AUTH_NO_TOKEN: 'DGII_AUTH_NO_TOKEN',
    ENV_NOT_CONFIGURED: 'DGII_ENV_NOT_CONFIGURED',
    HTTP_FAILED: 'DGII_HTTP_FAILED',
    SEND_ACECF_FAILED: 'DGII_SEND_ACECF_FAILED',
    STATUS_ACECF_FAILED: 'DGII_STATUS_ACECF_FAILED'
});

// ------------------------------------------------------------
// Resolver de endpoints según empresa
// ------------------------------------------------------------
function getDgiiEndpoints(company) {
    const env = String(company?.dgiiEnvironment || process.env.DGII_ENV || 'testecf');
    const base = DGII_BASE_URLS[env];
    if (!base) {
        throw new Error(`Unknown DGII environment: "${env}"`);
    }
    if (!base.auth) {
        throw new Error(
            `DGII environment "${env}" is not configured. ` +
            `Set DGII_PROD_AUTH_URL (and siblings) in .env`
        );
    }
    return base;
}

module.exports = {
    DGII_BASE_URLS,
    DGII_PATHS,
    DGII_TOKEN_REFRESH_WINDOW_MS,
    DGII_HTTP_TIMEOUT_MS,
    DGII_AUTH_TIMEOUT_MS,
    DGII_ERROR_CODES,
    getDgiiEndpoints
};