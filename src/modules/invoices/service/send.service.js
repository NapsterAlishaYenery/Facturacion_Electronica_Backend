// ============================================================
// service/send.service.js
// Envía el e-CF firmado a DGII, o el RFCE si es tipo 32 < 250K.
// ============================================================

const dgiiService = require('../../dgii/dgii.service');
const { AppError } = require('../../../shared/middlewares/error.middleware');
const { Company, Invoice, RfceDocument, AuditLog } = require('../../../models');

async function sendMyInvoice(companyId, invoiceId, reqUser, reqInfo = {}) {
    const company = await Company.findByPk(companyId);
    if (!company) throw new AppError('Company not found', 404, 'COMPANY_NOT_FOUND');

    const invoice = await Invoice.findOne({
        where: { id: invoiceId, companyId },
        include: [{ model: RfceDocument, as: 'rfce', required: false }]
    });
    if (!invoice) throw new AppError('Invoice not found', 404, 'INVOICE_NOT_FOUND');

    if (invoice.status === 'sent' || invoice.trackId) {
        throw new AppError(
            `Invoice already sent (trackId: ${invoice.trackId})`,
            409,
            'INVOICE_ALREADY_SENT'
        );
    }
    if (invoice.status !== 'signed' || !invoice.xmlSigned) {
        throw new AppError(
            'Invoice must be signed before sending. Call /sign first.',
            409,
            'INVOICE_NOT_SIGNED'
        );
    }

    const useRfce = dgiiService.shouldUseRfce(invoice);

    let dgiiResponse;
    let sentVia;

    if (useRfce) {
        if (!invoice.rfce || !invoice.rfce.xmlSigned) {
            throw new AppError(
                'RFCE is required for type 32 < 250K but not signed',
                409,
                'RFCE_NOT_SIGNED'
            );
        }
        dgiiResponse = await dgiiService.sendRfce(
            company,
            invoice.rfce.xmlSigned,
            `${company.rnc}${invoice.ncf}-RFCE.xml`
        );
        sentVia = 'rfce';

        await invoice.rfce.update({
            trackId: dgiiResponse.trackId,
            status: 'sent',
            dgiiResponse,
            sendAttempts: invoice.rfce.sendAttempts + 1
        });
    } else {
        dgiiResponse = await dgiiService.sendEcf(
            company,
            invoice.xmlSigned,
            `${company.rnc}${invoice.ncf}.xml`
        );
        sentVia = 'ecf';
    }

    await invoice.update({
        trackId: dgiiResponse.trackId,
        status: 'sent',
        dgiiResponse,
        sendAttempts: invoice.sendAttempts + 1
    });

    try {
        await AuditLog.create({
            companyId,
            userId: reqUser?.id ?? null,
            action: 'invoice.sent_to_dgii',
            entity: 'invoice',
            entityId: invoice.id,
            after: { ncf: invoice.ncf, sentVia, trackId: dgiiResponse.trackId },
            ip: reqInfo.ip || null,
            userAgent: reqInfo.userAgent || null
        });
    } catch { /* no-op */ }

    return {
        invoiceId: invoice.id,
        ncf: invoice.ncf,
        sentVia,
        trackId: dgiiResponse.trackId,
        status: 'sent',
        dgiiResponse
    };
}

module.exports = { sendMyInvoice };