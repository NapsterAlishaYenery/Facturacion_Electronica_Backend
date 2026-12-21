// ============================================================
// service/dgii-status.service.js
// Consulta el estado del e-CF individual en DGII y actualiza
// el status interno.
//
// NOTA: El RFCE es SÍNCRONO (no tiene trackId ni polling). Su
// estado final (accepted/rejected) se conoce en el momento del
// POST /send-rfce y queda guardado en rfce_documents.status.
// Este endpoint SOLO consulta el e-CF individual.
// ============================================================

const dgiiService = require('../../dgii/dgii.service');
const { AppError } = require('../../../shared/middlewares/error.middleware');
const { Company, Invoice, RfceDocument } = require('../../../models');

/**
 * Mapea el estado devuelto por DGII a tu status interno.
 */
function mapDgiiStatus(estadoDgii) {
    if (!estadoDgii) return null;
    const e = String(estadoDgii).toLowerCase();
    if (e === 'aceptado' || e === '1' || e === 'accepted') return 'accepted';
    if (e === 'rechazado' || e === '2' || e === 'rejected') return 'rejected';
    if (e === 'en proceso' || e === '3' || e === 'in_process' || e === 'enproceso') return 'in_process';
    return null;
}

async function getMyInvoiceDgiiStatus(companyId, invoiceId) {
    const company = await Company.findByPk(companyId);
    if (!company) throw new AppError('Company not found', 404, 'COMPANY_NOT_FOUND');

    const invoice = await Invoice.findOne({
        where: { id: invoiceId, companyId },
        include: [{ model: RfceDocument, as: 'rfce', required: false }]
    });
    if (!invoice) throw new AppError('Invoice not found', 404, 'INVOICE_NOT_FOUND');

    // El e-CF individual debe tener trackId (se asigna al enviarlo vía /send).
    // El RFCE NO tiene trackId — es síncrono.
    if (!invoice.trackId) {
        // Caso especial: 32 <250k con RFCE aceptado pero e-CF aún no enviado
        if (invoice.rfce?.status === 'accepted') {
            throw new AppError(
                'RFCE was accepted by DGII, but the individual e-CF has not been sent yet. ' +
                'Use POST /me/:id/send to send the e-CF 32 individual.',
                409,
                'ECF_NOT_SENT_YET'
            );
        }
        if (invoice.rfce?.status === 'rejected') {
            throw new AppError(
                'RFCE was rejected by DGII. Edit and re-sign the invoice to get a new NCF, ' +
                'then send the new RFCE before sending the e-CF.',
                409,
                'RFCE_REJECTED'
            );
        }
        throw new AppError(
            'Invoice has no trackId. Send it to DGII first.',
            409,
            'NOT_SENT_TO_DGII'
        );
    }

    // Consultar estado del e-CF en DGII
    const dgiiData = await dgiiService.getEcfStatus(company, invoice.trackId);

    const estadoDgii = dgiiData?.estado ?? dgiiData?.status ?? null;
    const newStatus = mapDgiiStatus(estadoDgii);

    if (newStatus) {
        await invoice.update({ status: newStatus, dgiiResponse: dgiiData });
    }

    return {
        invoiceId: invoice.id,
        ncf: invoice.ncf,
        source: 'ecf',
        trackId: invoice.trackId,
        currentStatus: newStatus || invoice.status,
        dgiiData,
        // Info extra de RFCE (si aplica) para que el cliente vea el contexto completo
        rfceStatus: invoice.rfce?.status ?? null
    };
}

module.exports = { getMyInvoiceDgiiStatus, mapDgiiStatus };