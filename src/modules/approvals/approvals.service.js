// ============================================================
// Servicio de Approvals (ACECF)
// ============================================================

const { Op } = require('sequelize');
const { DOMParser } = require('@xmldom/xmldom'); // reemplaza libxmljs2

const {
    Company,
    InboundEcfDocument,
    AuditLog
} = require('../../models');

const { AppError } = require('../../shared/middlewares/error.middleware');

// Solo generateACECF (SIN validateAcecfAgainstXSD por ahora)
const { generateACECF } = require('./acecf-generator');
const {
    ACECF_ESTADO,
    APPROVABLE_TYPES,
    INBOUND_STATUS,
    RETRYABLE_STATUSES
} = require('./approvals.constants');

// Firmador de ACECF
const { signAcecfXml } = require('../documents/sign');

// Facade DGII
const dgii = require('../dgii/dgii.service');


// ------------------------------------------------------------
// Parseo de fecha DGII: DD-MM-YYYY → Date (UTC midnight)
// ------------------------------------------------------------
function parseDgiDate(str) {
    const m = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(String(str).trim());
    if (!m) {
        throw new AppError(
            `Invalid date format: "${str}" (expected DD-MM-YYYY)`,
            400,
            'INVALID_DATE'
        );
    }
    const [, d, mo, y] = m;
    const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
    if (Number.isNaN(date.getTime())) {
        throw new AppError(`Invalid date: "${str}"`, 400, 'INVALID_DATE');
    }
    return date;
}
// ------------------------------------------------------------
// Parsing XML con @xmldom/xmldom (ya en package.json)
// ------------------------------------------------------------
function parseXml(xmlContent) {
    const errors = [];
    const parser = new DOMParser({
        errorHandler: {
            warning: () => { },
            error: (msg) => errors.push(msg),
            fatalError: (msg) => errors.push(msg)
        }
    });

    const doc = parser.parseFromString(xmlContent, 'text/xml');

    // xmldom a veces no lanza; checa parsererror
    if (errors.length > 0) {
        throw new Error(errors[0]);
    }
    const errNodes = doc.getElementsByTagName('parsererror');
    if (errNodes.length > 0) {
        throw new Error('XML parse error');
    }
    if (!doc.documentElement) {
        throw new Error('XML has no root element');
    }
    return doc;
}

function rootTagOf(xmlContent) {
    return parseXml(xmlContent).documentElement.tagName;
}

// Extrae los campos DGII del e-CF.
// Los tags son únicos en el documento, así que buscamos por nombre
// directamente (no necesitamos XPath).
function extractEcfFields(xmlContent) {
    const doc = parseXml(xmlContent);

    const get = (tagName) => {
        const nodes = doc.getElementsByTagName(tagName);
        if (!nodes || nodes.length === 0) return null;
        const text = String(nodes[0].textContent || '').trim();
        return text || null;
    };

    return {
        rncEmisor: get('RNCEmisor'),
        encf: get('eNCF'),
        tipoEcf: get('TipoeCF'),
        fechaEmisionRaw: get('FechaEmision'),
        montoTotalRaw: get('MontoTotal'),
        rncComprador: get('RNCComprador')
    };
}



// ------------------------------------------------------------
// Audit helper (adapta a tu schema real)
// ------------------------------------------------------------
async function writeAudit({ companyId, userId, action, entityId, before, after, reqInfo }) {
    try {
        await AuditLog.create({
            companyId: companyId || null,
            userId: userId || null,
            action,
            entity: 'InboundEcfDocument',
            entityId: entityId || null,
            before: before || null,
            after: after || null,
            ip: reqInfo?.ip || null,
            userAgent: reqInfo?.userAgent || null
        });
    } catch (e) {
        console.error('[approvals] AuditLog write failed:', e.message);
    }
}

// ============================================================
// 1) Recibir e-CF entrante
// ============================================================
async function receiveInboundEcf(companyId, xmlContent, reqUser, reqInfo) {
    if (!xmlContent || typeof xmlContent !== 'string') {
        throw new AppError('XML body is required', 400, 'XML_REQUIRED');
    }

    // 1. Parsear (y validar root)
    let rootName;
    try {
        rootName = rootTagOf(xmlContent);
    } catch (e) {
        throw new AppError(`Invalid XML: ${e.message}`, 400, 'INVALID_XML');
    }
    if (rootName !== 'ECF') {
        throw new AppError(
            `Expected <ECF> root, got <${rootName}>. Only e-CF documents can be approved.`,
            400,
            'NOT_ECF_DOCUMENT'
        );
    }

    // 2. Extraer campos
    const { rncEmisor, encf, tipoEcf, fechaEmisionRaw, montoTotalRaw, rncComprador } =
        extractEcfFields(xmlContent);

    if (!rncEmisor || !encf || !tipoEcf || !fechaEmisionRaw || !montoTotalRaw) {
        throw new AppError(
            'e-CF is missing required fields (RNCEmisor, eNCF, TipoeCF, FechaEmision, MontoTotal)',
            400,
            'INCOMPLETE_ECF'
        );
    }
    if (!rncComprador) {
        throw new AppError(
            'e-CF has no RNCComprador; this document cannot be approved via ACECF',
            400,
            'RNC_COMPRADOR_REQUIRED'
        );
    }

    // 3. Tipo aprobable
    if (!APPROVABLE_TYPES.includes(String(tipoEcf))) {
        throw new AppError(
            `Tipo e-CF ${tipoEcf} is not approvable (allowed: ${APPROVABLE_TYPES.join(', ')})`,
            400,
            'TYPE_NOT_APPROVABLE'
        );
    }

    // 4. Verificar que el comprador sea la empresa actual
    const company = await Company.findByPk(companyId);
    if (!company) throw new AppError('Company not found', 404, 'COMPANY_NOT_FOUND');

    const companyRnc = String(company.rnc).trim();
    const compradorRnc = String(rncComprador).trim();
    if (companyRnc !== compradorRnc) {
        throw new AppError(
            `RNCComprador (${compradorRnc}) does not match company RNC (${companyRnc})`,
            400,
            'RNC_MISMATCH'
        );
    }

    // 5. Duplicado
    const existing = await InboundEcfDocument.findOne({
        where: { rncEmisor, encf, rncComprador }
    });
    if (existing) {
        throw new AppError(
            `Duplicate inbound e-CF (${rncEmisor} / ${encf} / ${rncComprador})`,
            409,
            'DUPLICATE_ENTRY'
        );
    }

    // 6. Parsear fecha y crear
    const fechaEmision = parseDgiDate(fechaEmisionRaw);

    const record = await InboundEcfDocument.create({
        companyId,
        rncEmisor: String(rncEmisor),
        encf: String(encf),
        tipoEcf: String(tipoEcf),
        fechaEmision,
        montoTotal: Number(montoTotalRaw),
        rncComprador: String(rncComprador),
        xmlContent,
        status: INBOUND_STATUS.PENDING
    });

    // 7. Audit
    await writeAudit({
        companyId,
        userId: reqUser?.id,
        action: 'INBOUND_ECF_RECEIVED',
        entityId: record.id,
        after: {
            status: INBOUND_STATUS.PENDING,
            rncEmisor: record.rncEmisor,
            encf: record.encf,
            tipoEcf: record.tipoEcf,
            montoTotal: record.montoTotal
        },
        reqInfo
    });

    return record;
}

// ============================================================
// 2) Listar
// ============================================================
async function listInboundEcfs(companyId, filters = {}) {
    const { status, tipoEcf, rncEmisor, encf, page = 1, limit = 20 } = filters;

    const where = { companyId };
    if (status) where.status = status;
    if (tipoEcf) where.tipoEcf = tipoEcf;
    if (rncEmisor) where.rncEmisor = rncEmisor;
    if (encf) where.encf = encf;

    const { rows, count } = await InboundEcfDocument.findAndCountAll({
        where,
        order: [['createdAt', 'DESC']],
        offset: (page - 1) * limit,
        limit,
        // No devolvemos los TEXT gigantes en el listado
        attributes: {
            exclude: ['xmlContent', 'acecfXmlContent', 'acecfXmlSigned']
        }
    });

    return {
        items: rows,
        pagination: {
            total: count,
            page,
            limit,
            totalPages: Math.ceil(count / limit)
        }
    };
}

// ============================================================
// 3) Detalle
// ============================================================
async function getInboundEcfById(companyId, id) {
    const record = await InboundEcfDocument.findOne({ where: { id, companyId } });
    if (!record) throw new AppError('Inbound e-CF not found', 404, 'NOT_FOUND');
    return record;
}

// ============================================================
// 4) Aprobar / Rechazar
// ============================================================
async function approveInboundEcf(companyId, id, estado, motivoRechazo, fechaHoraAprobacionComercial, reqUser, reqInfo) {
    // a. Localizar y validar estado
    const record = await InboundEcfDocument.findOne({ where: { id, companyId } });
    if (!record) throw new AppError('Inbound e-CF not found', 404, 'NOT_FOUND');
    if (!RETRYABLE_STATUSES.includes(record.status)) {
        throw new AppError(
            `Cannot approve/reject a document in status "${record.status}"`,
            400,
            'INVALID_STATUS'
        );
    }
    if (Number(estado) === ACECF_ESTADO.RECHAZADO
        && (!motivoRechazo || !String(motivoRechazo).trim())) {
        throw new AppError('motivoRechazo is required when estado=2', 400, 'MOTIVO_REQUIRED');
    }

    const company = await Company.findByPk(companyId);
    if (!company) throw new AppError('Company not found', 404, 'COMPANY_NOT_FOUND');

    // b. Generar ACECF (sin firmar)

    let fechaHora;
    if (fechaHoraAprobacionComercial) {
        // Parsear DD-MM-YYYY HH:mm:ss (hora RD, sin timezone)
        const [fecha, hora] = String(fechaHoraAprobacionComercial).split(' ');
        const [d, m, y] = fecha.split('-').map(Number);
        const [hh, mm, ss] = hora.split(':').map(Number);
        fechaHora = new Date(Date.UTC(y, m - 1, d, hh + 4, mm, ss)); // RD = UTC-4
    } else {
        fechaHora = new Date();
    }

    const acecfXml = generateACECF({
        rncEmisor: record.rncEmisor,
        encf: record.encf,
        fechaEmision: record.fechaEmision,
        montoTotal: record.montoTotal,
        rncComprador: record.rncComprador,
        estado: Number(estado),
        detalleMotivoRechazo: motivoRechazo,
        fechaHoraAprobacionComercial: fechaHora
    });

    // c. Validación XSD opcional (log-only; no bloquea)


    // d. Firmar (ACECF) — usa el firmador de documents/sign
    const { xmlSigned: acecfXmlSigned } = await signAcecfXml(acecfXml, company);
    if (!acecfXmlSigned) {
        throw new AppError('Signing returned empty result', 500, 'SIGNING_FAILED');
    }

    // e. Enviar a DGII
    let finalStatus;
    let trackId = null;
    let dgiiResponse = null;
    let sendAttempts = record.sendAttempts;

    try {
        const resp = await dgii.sendACECF(company, acecfXmlSigned);
        sendAttempts += 1;

        dgiiResponse = resp || null;   // ← AGREGAR ESTA LÍNEA

        // Determinar status según la respuesta real de DGII
        const codigoDgii = String(resp?.codigo || '').trim();
        const estadoDgii = String(resp?.estado || '').toLowerCase();

        if (codigoDgii === '01' || estadoDgii.includes('aprobada')) {
            finalStatus = Number(estado) === ACECF_ESTADO.ACEPTADO
                ? INBOUND_STATUS.APPROVED
                : INBOUND_STATUS.REJECTED;
        } else if (codigoDgii === '02' || estadoDgii.includes('rechazada')) {
            finalStatus = INBOUND_STATUS.FAILED;
        } else {
            finalStatus = INBOUND_STATUS.SENT;
        }

        trackId = null;
    } catch (err) {
        sendAttempts += 1;
        dgiiResponse = {
            error: err.message,
            code: err.code || null,
            httpStatus: err.response?.status || null,
            body: err.response?.data || null,
            attemptedAt: new Date().toISOString()
        };
        finalStatus = INBOUND_STATUS.FAILED;
    }

    // f. Persistir
    const beforeSnapshot = { status: record.status, acecfEstado: record.acecfEstado };
    await record.update({
        acecfXmlContent: acecfXml,
        acecfXmlSigned,
        acecfEstado: Number(estado),
        acecfDetalleRechazo: Number(estado) === ACECF_ESTADO.RECHAZADO ? motivoRechazo : null,
        acecfFechaHora: fechaHora,
        status: finalStatus,
        trackId,
        dgiiResponse,
        sendAttempts
    });

    // g. Audit
    await writeAudit({
        companyId,
        userId: reqUser?.id,
        action: Number(estado) === ACECF_ESTADO.ACEPTADO
            ? 'INBOUND_ECF_APPROVED'
            : 'INBOUND_ECF_REJECTED',
        entityId: record.id,
        before: beforeSnapshot,
        after: {
            status: finalStatus,
            acecfEstado: Number(estado),
            trackId,
            motivoRechazo: motivoRechazo || null
        },
        reqInfo
    });

    return record;
}

// ============================================================
// 5) Consultar estado (solo lee DB, NO llama a DGII)
//
// ⚠️ ACECF NO tiene trackId ni polling. DGII responde síncrono
// en el mismo POST /AprobacionComercial con { codigo, estado, mensaje }.
// El estado ya quedó guardado en approveInboundEcf().
// Este endpoint solo devuelve el registro con su dgiiResponse.
// ============================================================
async function pollApprovalStatus(companyId, id) {
    const record = await InboundEcfDocument.findOne({ where: { id, companyId } });
    if (!record) throw new AppError('Inbound e-CF not found', 404, 'NOT_FOUND');

    return record;
}

module.exports = {
    receiveInboundEcf,
    listInboundEcfs,
    getInboundEcfById,
    approveInboundEcf,
    pollApprovalStatus
};