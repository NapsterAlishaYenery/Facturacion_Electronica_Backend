// src/modules/fe-inbound/fe-inbound.service.js
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { XMLParser } = require('fast-xml-parser');
const { createSeed, consumeSeedAtomic } = require('./seed.store');
const { verifyXmlDSig, checkCertValidity } = require('./xmldsig.service');
const logger = require('../../shared/logs/logger');

// Imports Seccion ECF reseiver 
const { parseEcfFields } = require('./ecf-parser.service');
const { validateCertMatchesEmisor, validateRequiredFields } = require('./ecf-validator.service');
const { findByKey, createDocument } = require('./inbound-documents.store');
const { resolveReceiverCompany } = require('./receiver-company.service'); // NEW
const AuditLog = require('../../models/auditLog.model');


const xmlParser = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    trimValues: true
});

function fail(message, statusCode, code) {
    const e = new Error(message);
    e.statusCode = statusCode;
    e.code = code;
    throw e;
}

async function buildSemillaXml({ ip = null } = {}) {
    const seedId = crypto.randomBytes(32).toString('base64url');
    const expiresAt = await createSeed(seedId, { ip });
    const fecha = new Date().toISOString();

    const xml =
        `<?xml version="1.0" encoding="utf-8"?>` +
        `<SemillaModel>` +
        `<valor>${seedId}</valor>` +
        `<fecha>${fecha}</fecha>` +
        `<expira>${expiresAt.toISOString()}</expira>` +
        `</SemillaModel>`;

    logger.info('fe-inbound seed issued', {
        ip,
        seedPrefix: seedId.slice(0, 8),      // solo primeros 8 chars, no la semilla completa
        expiresAt: expiresAt.toISOString()
    });


    return { seedId, xml };
}

async function validateSignedSeedAndIssueToken(rawXml, { ip = null } = {}) {
    let sigResult;
    try {
        sigResult = verifyXmlDSig(rawXml);
    } catch (err) {

        logger.warn('fe-inbound signature rejected', {
            ip,
            code: err.code || 'INVALID_XMLDSIG',
            reason: err.message
        });

        fail(err.message, 401, err.code || 'INVALID_XMLDSIG');
    }

    try {
        checkCertValidity(sigResult.certInfo);
    } catch (err) {
        fail(err.message, 401, err.code);
    }

    let parsed;
    try {
        parsed = xmlParser.parse(rawXml);
    } catch (err) {
        fail('XML firmado no parseable', 400, 'XML_PARSE_ERROR');
    }

    const valor = parsed?.SemillaModel?.valor
        ? String(parsed.SemillaModel.valor).trim()
        : '';

    if (!valor) {
        fail('Semilla ausente en XML firmado', 400, 'MISSING_SEED_VALUE');
    }

    const consumed = await consumeSeedAtomic(valor, {
        ip,
        certFp: sigResult.certInfo.fingerprint256
    });

    if (!consumed) {

        logger.warn('fe-inbound seed invalid/expired/replayed', {
            ip,
            seedPrefix: valor.slice(0, 8)
        });

        fail('Semilla inválida, expirada o ya utilizada', 401, 'SEED_INVALID_OR_USED');
    }

    logger.info('fe-inbound seed consumed', {
        ip,
        certFp: sigResult.certInfo.fingerprint256.slice(0, 16) + '...',
        certSubject: sigResult.certInfo.subject,
        matchedForm: sigResult.certInfo.matchedForm
    });

    const secret = process.env.FE_INBOUND_JWT_SECRET;
    if (!secret) {
        fail('FE_INBOUND_JWT_SECRET no configurado', 500, 'MISSING_JWT_SECRET');
    }

    const token = jwt.sign(
        {
            scope: 'fe-inbound',
            seed: valor,
            certFp: sigResult.certInfo.fingerprint256,
            certSubject: sigResult.certInfo.subject
        },
        secret,
        { expiresIn: '60m', audience: 'expedinap-fe-inbound', issuer: 'expedinap' }
    );

    const decoded = jwt.decode(token);
    return {
        token,
        expedido: new Date().toISOString(),
        expira: new Date(decoded.exp * 1000).toISOString()
    };
}

function verifyBearerToken(authHeader) {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    const secret = process.env.FE_INBOUND_JWT_SECRET;
    if (!secret) return null;

    try {
        const payload = jwt.verify(token, secret, {
            audience: 'expedinap-fe-inbound',
            issuer: 'expedinap'
        });
        if (payload.scope !== 'fe-inbound') return null;
        return payload;
    } catch {
        return null;
    }
}

// ---------- ARECF (DGII estándar, conforme al XSD) ----------

/**
 * Formatea una fecha como DGII: DD-MM-YYYY HH:MM:SS en hora RD (UTC-4).
 */
function formatDgiiDateTime(date = new Date()) {
    const dr = new Date(date.getTime() - 4 * 60 * 60 * 1000);
    const dd = String(dr.getUTCDate()).padStart(2, '0');
    const mm = String(dr.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = dr.getUTCFullYear();
    const hh = String(dr.getUTCHours()).padStart(2, '0');
    const mi = String(dr.getUTCMinutes()).padStart(2, '0');
    const ss = String(dr.getUTCSeconds()).padStart(2, '0');
    return `${dd}-${mm}-${yyyy} ${hh}:${mi}:${ss}`;
}

/**
 * Construye un ARECF conforme al XSD de DGII.
 *
 * @param {string} rncEmisor     - RNC del emisor del e-CF original (Yates o tú)
 * @param {string} rncComprador  - RNC del comprador del e-CF original (tú)
 * @param {string} encf          - eNCF del e-CF original
 * @param {0|1} estado           - 0 = Recibido (ok), 1 = No Recibido (rechazado)
 * @param {1|2|3|4} [codigoMotivo] - Solo si estado=1:
 *                                    1 = Error de Especificación
 *                                    2 = Error de Firma Digital
 *                                    3 = Envío Duplicado
 *                                    4 = RNC Comprador no Corresponde
 * @param {Date} [fechaHora]     - Default: ahora
 */
function buildArecfXml({ rncEmisor, rncComprador, encf, estado, codigoMotivo, fechaHora }) {
    const estadoInt = Number(estado) === 1 ? 1 : 0;
    const motivoXml = estadoInt === 1 && codigoMotivo
        ? `<CodigoMotivoNoRecibido>${Number(codigoMotivo)}</CodigoMotivoNoRecibido>`
        : '';
    const fechaStr = formatDgiiDateTime(fechaHora || new Date());

    return (
        `<?xml version="1.0" encoding="utf-8"?>` +
        `<ARECF>` +
        `<DetalleAcusedeRecibo>` +
        `<Version>1.0</Version>` +
        `<RNCEmisor>${rncEmisor || ''}</RNCEmisor>` +
        `<RNCComprador>${rncComprador || ''}</RNCComprador>` +
        `<eNCF>${encf || ''}</eNCF>` +
        `<Estado>${estadoInt}</Estado>` +
        motivoXml +
        `<FechaHoraAcuseRecibo>${fechaStr}</FechaHoraAcuseRecibo>` +
        `</DetalleAcusedeRecibo>` +
        `</ARECF>`
    );
}



async function processAprobacionComercial(/* rawXml */) {
    return {
        httpStatus: 200,
        xml: buildAckXml({ tipo: 'ACECF_ACK', rncEmisor: '', encf: '', estado: 'Aceptado' })
    };
}


async function processRecepcionEcf(rawXml, ctx = {}) {
    const { auth, ip, userAgent } = ctx;
    const baseAck = (overrides) => ({
        httpStatus: 200,
        xml: buildArecfXml({
            rncEmisor: overrides.rncEmisor || '',
            rncComprador: overrides.rncComprador || '',
            encf: overrides.encf || '',
            estado: overrides.estado === 1 ? 1 : 0,
            codigoMotivo: overrides.codigoMotivo
        })
    });

    // 1. Bien formado (barato, rechaza basura primero)
    if (!rawXml || !rawXml.trim()) {
        logger.warn('fe-inbound ecf rejected: empty', { ip });
        // 🔵 CAMBIO: estado 1 + codigoMotivo 1 (Error de Especificación)
        return baseAck({ estado: 1, codigoMotivo: 1 });
    }

    // 2. Firma XMLDSig
    let sigResult;
    try {
        sigResult = verifyXmlDSig(rawXml);
    } catch (err) {
        logger.warn('fe-inbound ecf rejected: signature', {
            ip, code: err.code, reason: err.message
        });
        // 🔵 CAMBIO: estado 1 + codigoMotivo 2 (Error de Firma Digital)
        return baseAck({ estado: 1, codigoMotivo: 2 });
    }

    // 3. Cert vigencia
    try {
        checkCertValidity(sigResult.certInfo);
    } catch (err) {
        logger.warn('fe-inbound ecf rejected: cert', { ip, code: err.code });
        // 🔵 CAMBIO: estado 1 + codigoMotivo 2 (cert vencido = falla de firma)
        return baseAck({ estado: 1, codigoMotivo: 2 });
    }

    // 4. Parsear campos
    let fields;
    try {
        fields = parseEcfFields(rawXml);
    } catch (err) {
        logger.warn('fe-inbound ecf rejected: parse', { ip, code: err.code });
        // 🔵 CAMBIO: estado 1 + codigoMotivo 1 (Error de Especificación)
        return baseAck({ estado: 1, codigoMotivo: 1 });
    }

    // 5. Campos requeridos
    try {
        validateRequiredFields(fields);
    } catch (err) {
        logger.warn('fe-inbound ecf rejected: fields', { ip, code: err.code });
        // 🔵 CAMBIO: incluye rncComprador + estado 1 + codigoMotivo 1
        return baseAck({
            rncEmisor: fields.rncEmisor,
            rncComprador: fields.rncComprador,
            encf: fields.encf,
            estado: 1,
            codigoMotivo: 1
        });
    }

    // 6. Cert ↔ RNCEmisor (SECURITY CHECK)
    try {
        validateCertMatchesEmisor(sigResult.certInfo, fields.rncEmisor);
    } catch (err) {
        logger.warn('fe-inbound ecf rejected: cert-rnc mismatch', {
            ip, code: err.code, rncEmisor: fields.rncEmisor
        });
        // 🔵 CAMBIO: incluye rncComprador + estado 1 + codigoMotivo 2
        return baseAck({
            rncEmisor: fields.rncEmisor,
            rncComprador: fields.rncComprador,
            encf: fields.encf,
            estado: 1,
            codigoMotivo: 2
        });
    }

    // 7. Resolver empresa receptora por RNCComprador
    let company;
    try {
        company = await resolveReceiverCompany(fields.rncComprador);
    } catch (err) {
        logger.warn('fe-inbound ecf rejected: receiver not found', {
            ip, rncComprador: fields.rncComprador
        });
        // 🔵 CAMBIO: incluye rncComprador + estado 1 + codigoMotivo 4
        // (RNC Comprador no Corresponde)
        return baseAck({
            rncEmisor: fields.rncEmisor,
            rncComprador: fields.rncComprador,
            encf: fields.encf,
            estado: 1,
            codigoMotivo: 4
        });
    }

    // 8. Idempotencia
    const existing = await findByKey(fields.rncEmisor, fields.encf, fields.rncComprador);
    if (existing) {
        logger.info('fe-inbound ecf duplicate (idempotent)', {
            ip, rncEmisor: fields.rncEmisor, encf: fields.encf,
            documentId: existing.id
        });
        // 🔵 CAMBIO: incluye rncComprador + estado 0 (Recibido, ya existía)
        return baseAck({
            rncEmisor: fields.rncEmisor,
            rncComprador: fields.rncComprador,
            encf: fields.encf,
            estado: 0
        });
    }

    // 9. Persistir
    let doc;
    try {
        doc = await createDocument({
            companyId: company.id,
            fields,
            rawXml
        });
    } catch (err) {
        // Race condition: dos POST en paralelo con el mismo e-CF
        // El UNIQUE lanza 23505 → tratamos como idempotente
        if (err.name === 'SequelizeUniqueConstraintError' || err.parent?.code === '23505') {
            logger.info('fe-inbound ecf duplicate (race)', {
                ip, rncEmisor: fields.rncEmisor, encf: fields.encf
            });
            // 🔵 CAMBIO: incluye rncComprador + estado 0
            return baseAck({
                rncEmisor: fields.rncEmisor,
                rncComprador: fields.rncComprador,
                encf: fields.encf,
                estado: 0
            });
        }
        throw err;
    }

    // 10. AuditLog
    try {
        await AuditLog.create({
            companyId: company.id,
            userId: null,
            action: 'fe-inbound.ecf.received',
            entity: 'inbound_ecf_document',
            entityId: doc.id,
            after: {
                rncEmisor: fields.rncEmisor,
                encf: fields.encf,
                tipoeCF: fields.tipoeCF,
                montoTotal: fields.montoTotal,
                certFp: sigResult.certInfo.fingerprint256,
                certSubject: sigResult.certInfo.subject,
                matchedForm: sigResult.certInfo.matchedForm
            },
            ip, userAgent
        });
    } catch (err) {
        // No bloquear la recepción por falla del audit
        logger.error('fe-inbound audit failed', { err: err.message, encf: fields.encf });
    }

    logger.info('fe-inbound ecf accepted', {
        ip,
        rncEmisor: fields.rncEmisor,
        encf: fields.encf,
        companyId: company.id,
        documentId: doc.id
    });

    // 11. Respuesta
    // 🔵 CAMBIO: incluye rncComprador + estado 0 (Recibido)
    return baseAck({
        rncEmisor: fields.rncEmisor,
        rncComprador: fields.rncComprador,
        encf: fields.encf,
        estado: 0
    });
}

module.exports = {
    buildSemillaXml,
    validateSignedSeedAndIssueToken,
    verifyBearerToken,
    processRecepcionEcf,
    processAprobacionComercial
};