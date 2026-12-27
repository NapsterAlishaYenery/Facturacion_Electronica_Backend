// ============================================================
// Servicio de Approvals (ACECF)
// ============================================================

const {
    Company,
    InboundEcfDocument,
    AuditLog
} = require('../../models');

const {
    ACECF_ESTADO,
    INBOUND_STATUS,
    RETRYABLE_STATUSES
} = require('./approvals.constants');

const { AppError } = require('../../shared/middlewares/error.middleware');

// Solo generateACECF (SIN validateAcecfAgainstXSD por ahora)
const { generateACECF } = require('./acecf-generator');


// Firmador de ACECF
const { signAcecfXml } = require('../documents/sign');

// Facade DGII
const dgii = require('../dgii/dgii.service');


// ------------------------------------------------------------
// Audit helper (adapta a tu schema real)
// ------------------------------------------------------------
async function writeAudit({ companyId, userId, action, entityId, before, after, reqInfo }) {
    try {
        await AuditLog.create({
            companyId: companyId || null,
            userId: userId || null,
            action,
            entity: 'inbound_ecf_document',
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
// 1) Listar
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
// 2) Detalle
// ============================================================
async function getInboundEcfById(companyId, id) {
    const record = await InboundEcfDocument.findOne({ where: { id, companyId } });
    if (!record) throw new AppError('Inbound e-CF not found', 404, 'NOT_FOUND');
    return record;
}

// ============================================================
// 3) Aprobar / Rechazar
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
// 4) Consultar estado (solo lee DB, NO llama a DGII)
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
    listInboundEcfs,
    getInboundEcfById,
    approveInboundEcf,
    pollApprovalStatus
};