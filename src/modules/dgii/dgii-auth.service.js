// ============================================================
// Autenticación DGII
// Flujo: GET semilla → firmar → POST validar → token (60 min)
//
// Caché en 2 niveles (memoria + DB) + in-flight dedup +
// refresh proactivo 5 min antes de expirar.
// ============================================================

const { AppError } = require('../../shared/middlewares/error.middleware');
const { DgiiToken } = require('../../models');
const { signSemillaXml } = require('../documents/sign');
const { callDgii, buildXmlForm } = require('./dgii-http.client');
const {
    DGII_PATHS,
    DGII_TOKEN_REFRESH_WINDOW_MS,
    DGII_AUTH_TIMEOUT_MS,
    DGII_ERROR_CODES,
    getDgiiEndpoints
} = require('./dgii.constants');

// ------------------------------------------------------------
// Nivel 1: caché en memoria
// ------------------------------------------------------------
const memoryCache = new Map();      // Map<companyId, { token, issuedAt, expiresAt }>
const inflightRefresh = new Map();  // Map<companyId, Promise<cache entry>>

function isFresh(entry) {
    // "fresco" = faltan > 5 min para expirar
    return entry && (entry.expiresAt.getTime() - DGII_TOKEN_REFRESH_WINDOW_MS > Date.now());
}

function isAlive(entry) {
    // "vivo" = aún no ha expirado (aunque esté en la ventana de refresh)
    return entry && entry.expiresAt.getTime() > Date.now();
}

function readMemory(companyId) {
    return memoryCache.get(String(companyId)) || null;
}

function writeMemory(companyId, entry) {
    memoryCache.set(String(companyId), entry);
}

function dropMemory(companyId) {
    memoryCache.delete(String(companyId));
}

// ------------------------------------------------------------
// Nivel 2: DB
// ------------------------------------------------------------
async function readDb(companyId) {
    const row = await DgiiToken.findOne({ where: { companyId } });
    if (!row) return null;
    return {
        token: row.token,
        issuedAt: new Date(row.issuedAt),
        expiresAt: new Date(row.expiresAt)
    };
}

async function writeDb(companyId, { token, issuedAt, expiresAt, rawResponse }) {
    await DgiiToken.upsert({
        companyId,
        token,
        issuedAt,
        expiresAt,
        rawResponse: rawResponse || null
    });
}

// ------------------------------------------------------------
// Nivel 3: llamar a DGII para obtener token nuevo
// ------------------------------------------------------------
async function requestNewToken(company) {
    if (!company) throw new AppError('Company is required', 400, 'COMPANY_REQUIRED');

    const endpoints = getDgiiEndpoints(company);

    // --- 1. GET semilla ---
    let semillaXml;
    try {
        const resp = await callDgii(
            company,
            `${endpoints.auth}${DGII_PATHS.semilla}`,
            {
                method: 'GET',
                skipAuth: true,
                timeoutMs: DGII_AUTH_TIMEOUT_MS,
                headers: { 'Accept': 'application/xml' }
            }
        );
        semillaXml = typeof resp.data === 'string' ? resp.data : null;
    } catch (err) {
        throw new AppError(
            `Failed to fetch DGII semilla: ${err.message}`,
            err.statusCode || 502,
            DGII_ERROR_CODES.AUTH_SEMILLA_FAILED
        );
    }

    if (!semillaXml || !semillaXml.includes('<SemillaModel')) {
        throw new AppError(
            'DGII semilla response did not contain a valid <SemillaModel> XML',
            502,
            DGII_ERROR_CODES.AUTH_SEMILLA_FAILED
        );
    }

    // --- 2. Firmar semilla con el cert de la empresa ---
    let signedSeed;
    try {
        const result = await signSemillaXml(semillaXml, company);
        signedSeed = result.xmlSigned;
    } catch (err) {
        throw new AppError(
            `Failed to sign DGII semilla: ${err.message}`,
            500,
            DGII_ERROR_CODES.AUTH_SIGN_FAILED
        );
    }

    // ⚠️ LOG TEMPORAL — quitar después
    console.log('=== SEMILLA FIRMADA (primeros 600 chars) ===');
    console.log(signedSeed.substring(0, 600));
    console.log('=== FIN ===');

    // --- 3. POST validar semilla (multipart, campo "xml") ---
    let authData;
    try {
        const form = buildXmlForm(signedSeed, 'semilla.xml');
        const resp = await callDgii(
            company,
            `${endpoints.auth}${DGII_PATHS.validarSemilla}`,
            {
                method: 'POST',
                skipAuth: true,
                timeoutMs: DGII_AUTH_TIMEOUT_MS,
                body: form
                // ⚠️ NO poner Content-Type: fetch lo setea con boundary
            }
        );
        authData = resp.data;
    } catch (err) {
        throw new AppError(
            `Failed to validate DGII semilla: ${err.message}`,
            err.statusCode || 502,
            DGII_ERROR_CODES.AUTH_VALIDATE_FAILED
        );
    }

    if (!authData || typeof authData !== 'object' || !authData.token) {
        throw new AppError(
            'DGII returned no token in validarsemilla response',
            502,
            DGII_ERROR_CODES.AUTH_NO_TOKEN
        );
    }

    const expiresAt = new Date(authData.expira);
    const issuedAt = authData.expedido ? new Date(authData.expedido) : new Date();

    if (Number.isNaN(expiresAt.getTime())) {
        throw new AppError(
            `DGII returned invalid "expira": ${authData.expira}`,
            502,
            DGII_ERROR_CODES.AUTH_NO_TOKEN
        );
    }

    return {
        token: authData.token,
        issuedAt,
        expiresAt,
        rawResponse: authData
    };
}

// ------------------------------------------------------------
// getValidToken — punto de entrada principal
// ------------------------------------------------------------
async function getValidToken(company) {
    if (!company || !company.id) {
        throw new AppError('Company is required', 400, 'COMPANY_REQUIRED');
    }
    const companyId = String(company.id);

    // 1. Memoria
    const mem = readMemory(companyId);
    if (isFresh(mem)) return mem.token;

    // 2. Memoria "viva" pero por expirar → refresh proactivo en background
    if (isAlive(mem) && !isFresh(mem)) {
        triggerBackgroundRefresh(company);
        return mem.token;
    }

    // 3. DB
    const db = await readDb(companyId);
    if (isFresh(db)) {
        writeMemory(companyId, db);
        return db.token;
    }
    if (isAlive(db)) {
        writeMemory(companyId, db);
        triggerBackgroundRefresh(company);
        return db.token;
    }

    // 4. Refresh síncrono (con dedup in-flight)
    return (await forceRefresh(company)).token;
}

// ------------------------------------------------------------
// forceRefresh — siempre va a DGII, pero con dedup
// ------------------------------------------------------------
async function forceRefresh(company) {
    const companyId = String(company.id);

    if (inflightRefresh.has(companyId)) {
        return inflightRefresh.get(companyId);
    }

    const promise = (async () => {
        try {
            const fresh = await requestNewToken(company);
            writeMemory(companyId, fresh);
            await writeDb(companyId, fresh);
            return fresh;
        } finally {
            inflightRefresh.delete(companyId);
        }
    })();

    inflightRefresh.set(companyId, promise);
    return promise;
}

// ------------------------------------------------------------
// refresh proactivo en background (no espera)
// ------------------------------------------------------------
function triggerBackgroundRefresh(company) {
    const companyId = String(company.id);
    if (inflightRefresh.has(companyId)) return; // ya hay uno

    forceRefresh(company).catch((err) => {
        console.error(`[dgii-auth] background refresh failed for ${companyId}:`, err.message);
    });
}

// ------------------------------------------------------------
// invalidateToken — llamada desde el http client en 401
// ------------------------------------------------------------
function invalidateToken(companyId) {
    const id = String(companyId);
    dropMemory(id);
    // No borramos la fila DB aquí: el siguiente getValidToken la verá expirada
    // y forzará refresh. Si la borráramos, un 401 por otra causa dejaría sin
    // token a todas las peticiones concurrentes.
}

// ------------------------------------------------------------
// getStatus — para el endpoint de diagnóstico
// ------------------------------------------------------------
async function getStatus(company) {
    const companyId = String(company.id);
    const mem = readMemory(companyId);
    const source = mem ? 'memory' : 'db';

    let entry = mem;
    if (!entry) {
        const db = await readDb(companyId);
        if (db) entry = db;
    }

    if (!entry) {
        return { hasToken: false, source: null };
    }

    return {
        hasToken: isAlive(entry),
        source,
        issuedAt: entry.issuedAt,
        expiresAt: entry.expiresAt,
        expiresInSeconds: Math.floor((entry.expiresAt.getTime() - Date.now()) / 1000),
        needsRefresh: !isFresh(entry)
    };
}

module.exports = {
    getValidToken,
    forceRefresh,
    invalidateToken,
    getStatus
};