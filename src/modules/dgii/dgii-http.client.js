// ============================================================
// Cliente HTTP DGII
// - Envuelve fetch nativo
// - Adjunta el token de la empresa automáticamente
// - Retry único ante 401 (fuerza refresh de token)
// - Normaliza errores a AppError
// ============================================================

const { AppError } = require('../../shared/middlewares/error.middleware');
const { DGII_HTTP_TIMEOUT_MS, DGII_ERROR_CODES } = require('./dgii.constants');

// Import circular controlado: el auth service usa el http client,
// pero el http client necesita getValidToken. Resolvemos con lazy require.
let _auth = null;
function getAuth() {
    if (!_auth) _auth = require('./dgii-auth.service');
    return _auth;
}

// ------------------------------------------------------------
// Helper: FormData con campo xml
// ------------------------------------------------------------
function buildXmlForm(xmlString, filename = 'document.xml') {
    const form = new FormData();
    const blob = new Blob([xmlString], { type: 'text/xml' });
    form.append('xml', blob, filename);
    return form;
}

// ------------------------------------------------------------
// fetch con timeout vía AbortController
// ------------------------------------------------------------
async function fetchWithTimeout(url, options = {}, timeoutMs = DGII_HTTP_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

// ------------------------------------------------------------
// Leer respuesta DGII (XML o JSON) de forma tolerante
// ------------------------------------------------------------
async function readDgiiResponse(resp) {
    const ct = resp.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
        try { return await resp.json(); } catch { return null; }
    }
    // por defecto asumimos texto/XML
    try { return await resp.text(); } catch { return null; }
}

// ------------------------------------------------------------
// Llamada autenticada a DGII
//
// @param {Company} company
// @param {string} url                - URL completa
// @param {object} options            - { method, body, headers, timeoutMs, skipAuth }
// @returns {Promise<{ status, data, headers }>}
// ------------------------------------------------------------
async function callDgii(company, url, options = {}) {
    const {
        method = 'GET',
        body = null,
        headers = {},
        timeoutMs = DGII_HTTP_TIMEOUT_MS,
        skipAuth = false,
        retryOn401 = true
    } = options;

    const baseHeaders = { ...headers };

    if (!skipAuth) {
        const { getValidToken } = getAuth();
        const token = await getValidToken(company);
        baseHeaders['Authorization'] = `Bearer ${token}`;
    }

    let resp;
    try {
        resp = await fetchWithTimeout(
            url,
            { method, body, headers: baseHeaders },
            timeoutMs
        );
    } catch (err) {
        if (err.name === 'AbortError') {
            throw new AppError(
                `DGII request timed out after ${timeoutMs}ms: ${method} ${url}`,
                504,
                DGII_ERROR_CODES.HTTP_FAILED
            );
        }
        throw new AppError(
            `DGII request failed: ${err.message}`,
            502,
            DGII_ERROR_CODES.HTTP_FAILED
        );
    }

    // 401 → invalidar + retry 1 vez
    if (resp.status === 401 && !skipAuth && retryOn401) {
        const { invalidateToken } = getAuth();
        invalidateToken(company.id);

        const { getValidToken } = getAuth();
        const newToken = await getValidToken(company);

        const retryHeaders = { ...baseHeaders, 'Authorization': `Bearer ${newToken}` };
        try {
            resp = await fetchWithTimeout(
                url,
                { method, body, headers: retryHeaders },
                timeoutMs
            );
        } catch (err) {
            throw new AppError(
                `DGII retry after 401 failed: ${err.message}`,
                502,
                DGII_ERROR_CODES.HTTP_FAILED
            );
        }
    }

    const data = await readDgiiResponse(resp);

    if (!resp.ok) {
        const detail = typeof data === 'string' ? data.slice(0, 500) : JSON.stringify(data).slice(0, 500);
        throw new AppError(
            `DGII HTTP ${resp.status} on ${method} ${url} — ${detail}`,
            resp.status,
            DGII_ERROR_CODES.HTTP_FAILED
        );
    }

    return { status: resp.status, data, headers: resp.headers };
}

module.exports = {
    callDgii,
    fetchWithTimeout,
    buildXmlForm,
    readDgiiResponse
};