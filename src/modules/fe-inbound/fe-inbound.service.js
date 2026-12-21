const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { createSeed, consumeSeed } = require('./seed.store');

function buildSemillaXml() {
    const seedId = crypto.randomBytes(12).toString('hex');
    const expiresAt = createSeed(seedId);
    const fecha = new Date().toISOString();

    const xml =
        `<?xml version="1.0" encoding="utf-8"?>` +
        `<SemillaModel>` +
        `<valor>${seedId}</valor>` +
        `<fecha>${fecha}</fecha>` +
        `<expira>${expiresAt.toISOString()}</expira>` +
        `</SemillaModel>`;

    return { seedId, xml };
}

function extractTag(xml, tag) {
    if (!xml || typeof xml !== 'string') return '';
    const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    return m ? m[1].trim() : '';
}

function verifyBearerToken(authHeader) {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return null;
    }
    const token = authHeader.slice(7).trim();
    const secret = process.env.FE_INBOUND_JWT_SECRET || process.env.JWT_SECRET;
    if (!secret) return null;

    try {
        return jwt.verify(token, secret);
    } catch {
        return null;
    }
}

async function validateSignedSeedAndIssueToken(rawXml) {
    // TODO: Verificar firma XMLDSig usando el certificado raíz/cadena descargado en Paso 8
    // (por ejemplo con xml-crypto + certificado CA de DGII en certificación).
    const valor = extractTag(rawXml, 'valor');
    if (!valor || !consumeSeed(valor)) {
        const err = new Error('Semilla inválida, expirada o ya utilizada');
        err.statusCode = 401;
        throw err;
    }

    const secret = process.env.FE_INBOUND_JWT_SECRET || process.env.JWT_SECRET;
    const expiresIn = '1h';
    const token = jwt.sign({ scope: 'fe-inbound', seed: valor }, secret, { expiresIn });
    const decoded = jwt.decode(token);

    return {
        token,
        expedido: new Date().toISOString(),
        expira: new Date(decoded.exp * 1000).toISOString()
    };
}

function buildAckXml({ tipo, rncEmisor, encf, estado, motivo = '' }) {
    const safeMotivo = String(motivo).replace(/[<>&"]/g, '');
    return (
        `<?xml version="1.0" encoding="utf-8"?>` +
        `<${tipo}>` +
        `<RNCEmisor>${rncEmisor || ''}</RNCEmisor>` +
        `<eNCF>${encf || ''}</eNCF>` +
        `<Estado>${estado}</Estado>` +
        (safeMotivo ? `<Motivo>${safeMotivo}</Motivo>` : '') +
        `</${tipo}>`
    );
}

async function processRecepcionEcf(rawXml) {
    // TODO: Validar XSD/firma XMLDSig del e-CF entrante y persistir en tu tabla de inbound/audit
    const rncEmisor = extractTag(rawXml, 'RNCEmisor');
    const encf = extractTag(rawXml, 'eNCF');

    if (!encf) {
        return {
            httpStatus: 400,
            xml: buildAckXml({
                tipo: 'ARECF',
                rncEmisor,
                encf,
                estado: 'Rechazado',
                motivo: 'eNCF ausente en XML'
            })
        };
    }

    return {
        httpStatus: 200,
        xml: buildAckXml({
            tipo: 'ARECF',
            rncEmisor,
            encf,
            estado: 'Aceptado'
        })
    };
}

async function processAprobacionComercial(rawXml) {
    // TODO: Validar firma XMLDSig del ACECF y actualizar estado en tu módulo approvals
    const rncEmisor = extractTag(rawXml, 'RNCEmisor');
    const encf = extractTag(rawXml, 'eNCF');

    if (!encf) {
        return {
            httpStatus: 400,
            xml: buildAckXml({
                tipo: 'ACECF_ACK',
                rncEmisor,
                encf,
                estado: 'Rechazado',
                motivo: 'eNCF ausente en XML'
            })
        };
    }

    return {
        httpStatus: 200,
        xml: buildAckXml({
            tipo: 'ACECF_ACK',
            rncEmisor,
            encf,
            estado: 'Aceptado'
        })
    };
}

module.exports = {
    buildSemillaXml,
    verifyBearerToken,
    validateSignedSeedAndIssueToken,
    processRecepcionEcf,
    processAprobacionComercial
};
