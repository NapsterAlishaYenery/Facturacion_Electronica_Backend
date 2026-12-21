// ============================================================
// service/send-rfce.service.js
// Fuerza el envío del RFCE aunque el e-CF no se haya enviado.
// ============================================================

const dgiiService = require('../../dgii/dgii.service');
const { AppError } = require('../../../shared/middlewares/error.middleware');
const { Company, Invoice, RfceDocument, AuditLog } = require('../../../models');

async function sendMyInvoiceRfce(companyId, invoiceId, reqUser, reqInfo = {}) {
    const company = await Company.findByPk(companyId);
    if (!company) throw new AppError('Company not found', 404, 'COMPANY_NOT_FOUND');

    const invoice = await Invoice.findOne({
        where: { id: invoiceId, companyId },
        include: [{ model: RfceDocument, as: 'rfce', required: true }]
    });
    if (!invoice) throw new AppError('Invoice not found', 404, 'INVOICE_NOT_FOUND');
    if (!invoice.rfce) throw new AppError('Invoice has no RFCE', 404, 'RFCE_NOT_FOUND');
    if (!invoice.rfce.xmlSigned) {
        throw new AppError('RFCE not signed', 409, 'RFCE_NOT_SIGNED');
    }

    // 🆕 Salvaguarda: el codigoSeguridad del RFCE debe coincidir con los
    // primeros 6 caracteres del <SignatureValue> del e-CF firmado.
    // Si no coincide, el RFCE está desincronizado (factura re-firmada sin
    // regenerar el RFCE, o RFCE con código placeholder '000000' por un fallo
    // silencioso en sign.service.js).
    if (!invoice.xmlSigned) {
        throw new AppError(
            'Invoice must be signed before sending its RFCE',
            409,
            'INVOICE_NOT_SIGNED'
        );
    }

    const sigMatch = invoice.xmlSigned.match(/<SignatureValue>([A-Za-z0-9+/=]+)<\/SignatureValue>/);
    if (!sigMatch) {
        throw new AppError(
            'Invoice signed XML has no valid SignatureValue',
            409,
            'INVOICE_SIGNATURE_INVALID'
        );
    }

    const expectedCode = sigMatch[1].substring(0, 6);
    const rfceCode = invoice.rfce.codigoSeguridad;

    if (rfceCode !== expectedCode) {
        throw new AppError(
            `RFCE securityCode (${rfceCode}) does not match the current invoice signature (${expectedCode}). ` +
            `The invoice may have been re-signed or edited. ` +
            `Re-sign the invoice to regenerate the RFCE, then try again.`,
            409,
            'RFCE_OUT_OF_SYNC'
        );
    }

    // 🆕 Validación por status (reemplaza la validación por trackId)
    // El RFCE es síncrono: si ya está accepted o rejected, no se puede reenviar.
    // Ambos estados consumen el NCF (codigo 75 si reintentas).
    if (['accepted', 'rejected'].includes(invoice.rfce.status)) {
        throw new AppError(
            `RFCE already processed by DGII (status: ${invoice.rfce.status}, ` +
            `lastResponse: ${JSON.stringify(invoice.rfce.dgiiResponse)})`,
            409,
            'RFCE_ALREADY_PROCESSED'
        );
    }

    const dgiiResponse = await dgiiService.sendRfce(
        company,
        invoice.rfce.xmlSigned,
        `${company.rnc}${invoice.ncf}.xml`
    );

    // El endpoint de RFCE devuelve el resultado final síncrono (no hay trackId).
    // codigo 1 = Aceptado, codigo 2 = Rechazado
    const codigo = Number(dgiiResponse.codigo);
    const isAccepted = codigo === 1;
    const isRejected = codigo === 2;
    const newStatus = isAccepted ? 'accepted' : (isRejected ? 'rejected' : 'sent');

    await invoice.rfce.update({
        status: newStatus,
        dgiiResponse,
        sendAttempts: invoice.rfce.sendAttempts + 1
    });

    try {
        await AuditLog.create({
            companyId,
            userId: reqUser?.id ?? null,
            action: isAccepted
                ? 'rfce.accepted_by_dgii'
                : (isRejected ? 'rfce.rejected_by_dgii' : 'rfce.sent_to_dgii'),
            entity: 'rfce_document',
            entityId: invoice.rfce.id,
            after: {
                ncf: invoice.ncf,
                codigo,
                estado: dgiiResponse.estado,
                mensajes: dgiiResponse.mensajes,
                secuenciaUtilizada: dgiiResponse.secuenciaUtilizada
            },
            ip: reqInfo.ip || null,
            userAgent: reqInfo.userAgent || null
        });
    } catch { /* no-op */ }

    if (isRejected) {
        throw new AppError(
            `RFCE rejected by DGII: ${JSON.stringify(dgiiResponse.mensajes)}. ` +
            `secuenciaUtilizada: ${dgiiResponse.secuenciaUtilizada}. ` +
            `If secuenciaUtilizada=true, you must edit and re-sign the invoice to get a new NCF.`,
            409,
            'RFCE_REJECTED_BY_DGII'
        );
    }

    return {
        invoiceId: invoice.id,
        ncf: invoice.ncf,
        codigo,
        estado: dgiiResponse.estado,
        secuenciaUtilizada: dgiiResponse.secuenciaUtilizada,
        dgiiResponse
    };
}

module.exports = { sendMyInvoiceRfce };