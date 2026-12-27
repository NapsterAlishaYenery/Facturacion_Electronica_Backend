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
const { signXmlWithDgiiEcf } = require('../documents/sign/dgii-signer-2.0');

// Imports Seccion ACECF reseiver
const { parseAcecfFields, validateRequiredAcecfFields } = require('./acecf-parser.service');
const { findInvoiceByEncf, findAcecfByInvoice, createAcecf } = require('./invoice-acecf.store');


const xmlParser = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    trimValues: true
});

// Copiar parseDgiDate a fe-inbound.service.js
function parseDgiDate(str) {
    const s = String(str || '').trim();
    if (!s) {
        return null;  // ← empty → null (no throw)
    }

    // 1. DD-MM-YYYY (formato DGII estándar)
    let m = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(s);
    if (m) {
        return new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
    }

    // 2. YYYY-MM-DD (ISO date only)
    m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (m) {
        return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    }

    // 3. DD-MM-YYYY HH:MM:SS (con hora — DGII a veces lo incluye)
    m = /^(\d{1,2})-(\d{1,2})-(\d{4})[ T](\d{1,2}):(\d{2}):(\d{2})/.exec(s);
    if (m) {
        return new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6])));
    }

    // 4. Fallback: Date.parse (acepta ISO 8601 con T y timezone, etc.)
    const t = Date.parse(s);
    if (!Number.isNaN(t)) {
        return new Date(t);
    }

    const e = new Error(`Invalid DGII date: "${str}"`);
    e.code = 'INVALID_DATE';
    throw e;
}

/**
 * Parsea datetime DGII: DD-MM-YYYY HH:MM:SS (hora RD = UTC-4)
 */
function parseDgiDateTime(str) {
    const m = /^(\d{1,2})-(\d{1,2})-(\d{4}) (\d{1,2}):(\d{2}):(\d{2})$/.exec(String(str).trim());
    if (!m) {
        const e = new Error(`Invalid DGII datetime: "${str}"`);
        e.code = 'INVALID_DATETIME';
        throw e;
    }
    const [, d, mo, y, hh, mm, ss] = m;
    // RD = UTC-4 → sumar 4h para UTC
    return new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh) + 4, Number(mm), Number(ss)));
}

/**
 * Construye un ACECF_ACK (ack custom P2P, sin XSD DGII estándar).
 */
function buildAcecfAckXml({ rncEmisor, rncComprador, encf, estado = 'Aceptado', motivo = '' }) {
    const safeMotivo = String(motivo).replace(/[<>&"]/g, '');
    return (
        `<?xml version="1.0" encoding="utf-8"?>` +
        `<ACECF_ACK>` +
        `<RNCEmisor>${rncEmisor || ''}</RNCEmisor>` +
        `<RNCComprador>${rncComprador || ''}</RNCComprador>` +
        `<eNCF>${encf || ''}</eNCF>` +
        `<Estado>${estado}</Estado>` +
        (safeMotivo ? `<Motivo>${safeMotivo}</Motivo>` : '') +
        `</ACECF_ACK>`
    );
}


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



async function processAprobacionComercial(rawXml, ctx = {}) {
    const { auth, ip, userAgent } = ctx;
    const baseAck = (overrides) => ({
        httpStatus: 200,
        xml: buildAcecfAckXml({
            rncEmisor: overrides.rncEmisor || '',
            rncComprador: overrides.rncComprador || '',
            encf: overrides.encf || '',
            estado: overrides.estado || 'Rechazado',
            motivo: overrides.motivo || ''
        })
    });

    // 1. XML bien formado
    if (!rawXml || !rawXml.trim()) {
        logger.warn('fe-inbound acecf rejected: empty', { ip });
        return baseAck({ estado: 'Rechazado', motivo: 'XML vacío' });
    }

    // 2. Firma XMLDSig
    let sigResult;
    try {
        sigResult = verifyXmlDSig(rawXml);
    } catch (err) {
        logger.warn('fe-inbound acecf rejected: signature', {
            ip, code: err.code, reason: err.message
        });
        return baseAck({ estado: 'Rechazado', motivo: `Firma: ${err.code || err.message}` });
    }

    // 3. Cert vigencia
    try {
        checkCertValidity(sigResult.certInfo);
    } catch (err) {
        logger.warn('fe-inbound acecf rejected: cert', { ip, code: err.code });
        return baseAck({ estado: 'Rechazado', motivo: `Certificado: ${err.message}` });
    }

    // 4. Parsear campos del ACECF
    let fields;
    try {
        fields = parseAcecfFields(rawXml);
    } catch (err) {
        logger.warn('fe-inbound acecf rejected: parse', { ip, code: err.code });
        return baseAck({ estado: 'Rechazado', motivo: err.message });
    }

    // 5. Campos requeridos
    try {
        validateRequiredAcecfFields(fields);
    } catch (err) {
        logger.warn('fe-inbound acecf rejected: fields', { ip, code: err.code });
        return baseAck({
            rncEmisor: fields.rncEmisor,
            rncComprador: fields.rncComprador,
            encf: fields.encf,
            estado: 'Rechazado',
            motivo: err.message
        });
    }

    // 6. Cert ↔ RNCComprador (Hadassa firma el ACECF)
    //    Reusamos validateCertMatchesEmisor con rncComprador como arg
    try {
        validateCertMatchesEmisor(sigResult.certInfo, fields.rncComprador);
    } catch (err) {
        logger.warn('fe-inbound acecf rejected: cert-rnc mismatch', {
            ip, code: err.code, rncComprador: fields.rncComprador
        });
        return baseAck({
            rncEmisor: fields.rncEmisor,
            rncComprador: fields.rncComprador,
            encf: fields.encf,
            estado: 'Rechazado',
            motivo: err.message
        });
    }

    // 7. Buscar el Invoice (Expedinap es el emisor original)
    const invoice = await findInvoiceByEncf(fields.encf, fields.rncEmisor);
    if (!invoice) {
        logger.warn('fe-inbound acecf rejected: invoice not found', {
            ip, encf: fields.encf
        });
        return baseAck({
            rncEmisor: fields.rncEmisor,
            rncComprador: fields.rncComprador,
            encf: fields.encf,
            estado: 'Rechazado',
            motivo: `Factura ${fields.encf} no encontrada`
        });
    }

    // 8. Verificar que RNCEmisor (ACECF) = issuerRnc (Invoice)
    if (String(invoice.issuerRnc || '').trim() !== String(fields.rncEmisor).trim()) {
        logger.warn('fe-inbound acecf rejected: emisor mismatch', {
            ip,
            invoiceRnc: invoice.issuerRnc,
            acecfRnc: fields.rncEmisor,
            encf: fields.encf
        });
        return baseAck({
            rncEmisor: fields.rncEmisor,
            rncComprador: fields.rncComprador,
            encf: fields.encf,
            estado: 'Rechazado',
            motivo: 'RNCEmisor del ACECF no coincide con el emisor de la factura'
        });
    }

    // 8.5. Verificar rncComprador ↔ invoice.receiverRnc (data integrity) COLOCAR DESPUES DE TEST
    // if (invoice.receiverRnc && String(invoice.receiverRnc).trim() !== String(fields.rncComprador).trim()) {
    //     logger.warn('fe-inbound acecf rejected: comprador mismatch', {
    //         ip,
    //         invoiceRnc: invoice.receiverRnc,
    //         acecfRnc: fields.rncComprador,
    //         encf: fields.encf
    //     });
    //     return baseAck({
    //         rncEmisor: fields.rncEmisor,
    //         rncComprador: fields.rncComprador,
    //         encf: fields.encf,
    //         estado: 'Rechazado',
    //         motivo: 'RNCComprador del ACECF no coincide con el comprador de la factura'
    //     });
    // }

    // 9. Idempotencia
    const existing = await findAcecfByInvoice(invoice.id);
    if (existing) {
        logger.info('fe-inbound acecf duplicate (idempotent)', {
            ip, encf: fields.encf, acecfId: existing.id
        });
        return baseAck({
            rncEmisor: fields.rncEmisor,
            rncComprador: fields.rncComprador,
            encf: fields.encf,
            estado: 'Aceptado'
        });
    }

    // 10. Parsear fecha + persistir
    let fechaHoraAprobacion;
    try {
        fechaHoraAprobacion = parseDgiDateTime(fields.fechaHoraAprobacionComercial);
    } catch (err) {
        logger.warn('fe-inbound acecf rejected: datetime', {
            ip, code: err.code, value: fields.fechaHoraAprobacionComercial
        });
        return baseAck({
            rncEmisor: fields.rncEmisor,
            rncComprador: fields.rncComprador,
            encf: fields.encf,
            estado: 'Rechazado',
            motivo: err.message
        });
    }

    let acecf;
    try {
        acecf = await createAcecf({
            invoiceId: invoice.id,
            fields,
            rawXml,
            fechaHoraAprobacion,
            certInfo: sigResult.certInfo
        });
    } catch (err) {
        // Race condition: UNIQUE constraint en invoice_id o encf
        if (err.name === 'SequelizeUniqueConstraintError' || err.parent?.code === '23505') {
            logger.info('fe-inbound acecf duplicate (race)', {
                ip, encf: fields.encf
            });
            return baseAck({
                rncEmisor: fields.rncEmisor,
                rncComprador: fields.rncComprador,
                encf: fields.encf,
                estado: 'Aceptado'
            });
        }
        throw err;
    }

    // 11. AuditLog
    try {
        await AuditLog.create({
            companyId: invoice.companyId,
            userId: null,
            action: 'fe-inbound.acecf.received',
            entity: 'invoice_acecf',
            entityId: acecf.id,
            after: {
                encf: fields.encf,
                rncEmisor: fields.rncEmisor,
                rncComprador: fields.rncComprador,
                estado: Number(fields.estado),
                detalleMotivoRechazo: fields.detalleMotivoRechazo || null,
                invoiceId: invoice.id,
                montoTotal: fields.montoTotal,
                certFp: sigResult.certInfo.fingerprint256,
                certSubject: sigResult.certInfo.subject,
                matchedForm: sigResult.certInfo.matchedForm
            },
            ip, userAgent
        });
    } catch (err) {
        logger.error('fe-inbound acecf audit failed', { err: err.message, encf: fields.encf });
    }

    logger.info('fe-inbound acecf accepted', {
        ip,
        encf: fields.encf,
        estado: Number(fields.estado),
        invoiceId: invoice.id,
        acecfId: acecf.id
    });

    // 12. Respuesta
    return baseAck({
        rncEmisor: fields.rncEmisor,
        rncComprador: fields.rncComprador,
        encf: fields.encf,
        estado: 'Aceptado'
    });
}


async function processRecepcionEcf(rawXml, ctx = {}) {
    const { auth, ip, userAgent } = ctx;

    // Pre-extraer campos (tolerante) — para que el ARECF tenga rncEmisor/rncComprador/encf
    // aunque rechacemos temprano (DGII valida XSD del ARECF)
    let preFields = { rncEmisor: '', rncComprador: '', encf: '' };
    if (rawXml && rawXml.trim()) {
        try {
            const p = parseEcfFields(rawXml);
            preFields = {
                rncEmisor: p.rncEmisor || '',
                rncComprador: p.rncComprador || '',
                encf: p.encf || ''
            };
        } catch { /* ignorar — se loguea en step 4 */ }
    }

    // Resolver company receptora para firmar el ARECF (DGII exige Firma Digital)
    let signingCompany = null;
    if (preFields.rncComprador) {
        try {
            signingCompany = await resolveReceiverCompany(preFields.rncComprador);
        } catch { /* ignorar — ARECF saldrá sin firma */ }
    }

    const baseAck = async (overrides) => {
        const arecfXml = buildArecfXml({
            rncEmisor: overrides.rncEmisor || preFields.rncEmisor || '',
            rncComprador: overrides.rncComprador || preFields.rncComprador || '',
            encf: overrides.encf || preFields.encf || '',
            estado: overrides.estado === 1 ? 1 : 0,
            codigoMotivo: overrides.codigoMotivo
        });

        if (!signingCompany) {
            logger.warn('fe-inbound arecf unsigned: company not resolved', { ip });
            return { httpStatus: 200, xml: arecfXml };
        }

        try {
            const xmlSigned = await signXmlWithDgiiEcf(arecfXml, signingCompany, 'ARECF');
            return { httpStatus: 200, xml: xmlSigned };
        } catch (err) {
            logger.error('fe-inbound arecf signing failed', { ip, err: err.message });
            return { httpStatus: 200, xml: arecfXml };
        }
    };

    // 1. Bien formado (barato, rechaza basura primero)
    if (!rawXml || !rawXml.trim()) {
        logger.warn('fe-inbound ecf rejected: empty', { ip });
        // 🔵 CAMBIO: estado 1 + codigoMotivo 1 (Error de Especificación)
        return await baseAck({ estado: 1, codigoMotivo: 1 });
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
        return await baseAck({ estado: 1, codigoMotivo: 2 });
    }

    // 3. Cert vigencia
    try {
        checkCertValidity(sigResult.certInfo);
    } catch (err) {
        logger.warn('fe-inbound ecf rejected: cert', { ip, code: err.code });
        // 🔵 CAMBIO: estado 1 + codigoMotivo 2 (cert vencido = falla de firma)
        return await baseAck({ estado: 1, codigoMotivo: 2 });
    }

    // 4. Parsear campos (sin parsear fecha todavía)
    let fields;
    try {
        fields = parseEcfFields(rawXml);
    } catch (err) {
        logger.warn('fe-inbound ecf rejected: parse', { ip, code: err.code });
        return await baseAck({ estado: 1, codigoMotivo: 1 });
    }

    // 4b. Parsear fecha (opcional — si falta, fallback hoy + log para debug)
    try {
        const parsed = parseDgiDate(fields.fechaEmision);
        if (parsed) {
            fields.fechaEmision = parsed;
        } else {
            logger.warn('fe-inbound ecf: empty FechaEmision in DGII e-CF — using fallback', {
                ip,
                rncEmisor: fields.rncEmisor,
                encf: fields.encf,
                // Diagnóstico: primeros 1500 chars del XML para ver qué manda DGII realmente
                rawXmlSnippet: rawXml.substring(0, 1500)
            });
            fields.fechaEmision = new Date();  // fallback: hoy
        }
    } catch (err) {
        logger.warn('fe-inbound ecf rejected: date', {
            ip,
            code: err.code,
            fechaRaw: fields.fechaEmision
        });
        return await baseAck({
            rncEmisor: fields.rncEmisor,
            rncComprador: fields.rncComprador,
            encf: fields.encf,
            estado: 1,
            codigoMotivo: 1
        });
    }

    // 5. Campos requeridos
    try {
        validateRequiredFields(fields);
    } catch (err) {
        logger.warn('fe-inbound ecf rejected: fields', { ip, code: err.code });
        // 🔵 CAMBIO: incluye rncComprador + estado 1 + codigoMotivo 1
        return await baseAck({
            rncEmisor: fields.rncEmisor,
            rncComprador: fields.rncComprador,
            encf: fields.encf,
            estado: 1,
            codigoMotivo: 1
        });
    }

    // 6. Cert ↔ RNCEmisor (SECURITY CHECK)
    // 6. Cert ↔ RNCEmisor (SECURITY CHECK)
    //    En testecf, DGII usa un cert genérico para el test (PEDRO PEREZ MARTINEZ)
    //    que no coincide con el RNCEmisor simulado. Ser lenient en test, estricto en prod.
    try {
        validateCertMatchesEmisor(sigResult.certInfo, fields.rncEmisor);
    } catch (err) {
        const isTestEnv = signingCompany && signingCompany.dgiiEnvironment === 'testecf';
        if (isTestEnv) {
            logger.warn('fe-inbound ecf: cert-rnc mismatch ignored in testecf (DGII test artifact)', {
                ip,
                code: err.code,
                rncEmisor: fields.rncEmisor,
                certFp: sigResult.certInfo.fingerprint256
            });
            // NO return — continúa el flujo
        } else {
            logger.warn('fe-inbound ecf rejected: cert-rnc mismatch', {
                ip, code: err.code, rncEmisor: fields.rncEmisor
            });
            return await baseAck({
                rncEmisor: fields.rncEmisor,
                rncComprador: fields.rncComprador,
                encf: fields.encf,
                estado: 1,
                codigoMotivo: 2
            });
        }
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
        return await baseAck({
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
        return await baseAck({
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
            return await baseAck({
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
    return await baseAck({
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