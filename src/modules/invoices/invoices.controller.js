// ============================================================
// Controlador de facturas
// Pendiente: agregar controladores cuando se implementen los endpoints
// ============================================================

const invoicesService = require('./invoices.service');
const catchAsync = require('../../shared/utils/catchAsync');

// ------------------------------------------------------------
// GET /api/invoices/me
// ------------------------------------------------------------
const listMyInvoices = catchAsync(async (req, res) => {
    const result = await invoicesService.listMyInvoices(
        req.user.companyId,
        req.validated.query
    );

    res.json({
        success: true,
        message: 'OK',
        data: {
            invoices: result.items,
            pagination: result.pagination
        }
    });
});

// ------------------------------------------------------------
// GET /api/invoices/me/:id
// ------------------------------------------------------------
const getMyInvoiceById = catchAsync(async (req, res) => {
    const result = await invoicesService.getMyInvoiceById(
        req.user.companyId,
        req.params.id
    );

    res.json({
        success: true,
        message: 'OK',
        data: { invoice: result.invoice }
    });
});

// ------------------------------------------------------------
// POST /api/invoices/me
// ------------------------------------------------------------
const createMyInvoice = catchAsync(async (req, res) => {
    const reqInfo = {
        ip: req.ip,
        userAgent: req.get('user-agent')
    };

    const result = await invoicesService.createMyInvoice(
        req.user.companyId,
        req.body,
        req.user,
        reqInfo
    );

    res.status(201).json({
        success: true,
        message: 'Invoice created successfully',
        data: { invoice: result.invoice }
    });
});

// ------------------------------------------------------------
// PATCH /api/invoices/me/:id
// ------------------------------------------------------------
const updateMyInvoice = catchAsync(async (req, res) => {
    const reqInfo = {
        ip: req.ip,
        userAgent: req.get('user-agent')
    };

    const result = await invoicesService.updateMyInvoice(
        req.user.companyId,
        req.params.id,
        req.body,
        req.user,
        reqInfo
    );

    res.json({
        success: true,
        message: 'Invoice updated successfully',
        data: { invoice: result.invoice }
    });
});

// ------------------------------------------------------------
// DELETE /api/invoices/me/:id
// ------------------------------------------------------------
const deleteMyInvoice = catchAsync(async (req, res) => {
    const reqInfo = {
        ip: req.ip,
        userAgent: req.get('user-agent')
    };

    const result = await invoicesService.deleteMyInvoice(
        req.user.companyId,
        req.params.id,
        req.user,
        reqInfo
    );

    res.json({
        success: true,
        message: 'Invoice deleted successfully',
        data: {
            ncf: result.before.ncf,
            note: result.note
        }
    });
});

// ------------------------------------------------------------
// GET /api/invoices (admin)
// ------------------------------------------------------------
const listAllInvoices = catchAsync(async (req, res) => {
    const result = await invoicesService.listAllInvoices(req.validated.query);

    res.json({
        success: true,
        message: 'OK',
        data: {
            invoices: result.items,
            pagination: result.pagination
        }
    });
});

// ------------------------------------------------------------
// GET /api/invoices/:id (admin)
// ------------------------------------------------------------
const getInvoiceById = catchAsync(async (req, res) => {
    const result = await invoicesService.getInvoiceById(req.params.id);

    res.json({
        success: true,
        message: 'OK',
        data: { invoice: result.invoice }
    });
});

// ------------------------------------------------------------
// GET /api/invoices/me/:id/pdf?format=a4|ticket|half
// ------------------------------------------------------------
const getMyInvoicePDF = catchAsync(async (req, res) => {
    const format = req.query.format || 'a4';

    const result = await invoicesService.getMyInvoicePDF(
        req.user.companyId,
        req.params.id,
        format
    );

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
        'Content-Disposition',
        `inline; filename="${result.ncf}-${result.format}.pdf"`
    );
    res.setHeader('Content-Length', result.buffer.length);

    res.send(result.buffer);
});

// ------------------------------------------------------------
// GET /api/invoices/me/:id/xml?type=unsigned|signed
// ------------------------------------------------------------
const getMyInvoiceXML = catchAsync(async (req, res) => {
    const type = req.validated.query.type || 'unsigned';

    const result = await invoicesService.getMyInvoiceXML(
        req.user.companyId,
        req.params.id,
        type
    );

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader(
        'Content-Disposition',
        `attachment; filename="${result.ncf}${result.type === 'signed' ? '.signed' : ''}.xml"`
    );
    res.setHeader('Content-Length', Buffer.byteLength(result.xml, 'utf8'));

    res.send(result.xml);
});


// ------------------------------------------------------------
// GET /api/invoices/me/:id/xml/rfce?type=unsigned|signed
// ------------------------------------------------------------
const getMyInvoiceRFCEXML = catchAsync(async (req, res) => {
    const type = req.validated.query.type || 'unsigned';

    const result = await invoicesService.getMyInvoiceRFCEXML(
        req.user.companyId,
        req.params.id,
        type
    );

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader(
        'Content-Disposition',
        `attachment; filename="${result.ncf}-RFCE${result.type === 'signed' ? '.signed' : ''}.xml"`
    );
    res.setHeader('Content-Length', Buffer.byteLength(result.xml, 'utf8'));

    res.send(result.xml);
});


// ------------------------------------------------------------
// Firmar una factura (company_admin)
// POST /api/invoices/me/:id/sign
// ------------------------------------------------------------
const signMyInvoice = catchAsync(async (req, res) => {
    const reqInfo = {
        ip: req.ip,
        userAgent: req.get('user-agent')
    };

    const result = await invoicesService.signMyInvoice(
        req.user.companyId,
        req.params.id,
        req.user,
        reqInfo
    );

    res.json({
        success: true,
        message: 'Invoice signed successfully',
        data: result
    });
});


// ------------------------------------------------------------
// POST /api/invoices/me/:id/send
// Envía el e-CF firmado a DGII (o RFCE si es tipo 32 < 250K)
// ------------------------------------------------------------
const sendMyInvoice = catchAsync(async (req, res) => {
    const reqInfo = { ip: req.ip, userAgent: req.get('user-agent') };

    const result = await invoicesService.sendMyInvoice(
        req.user.companyId,
        req.params.id,
        req.user,
        reqInfo
    );

    res.json({
        success: true,
        message: result.sentVia === 'rfce'
            ? 'RFCE sent to DGII successfully'
            : 'Invoice sent to DGII successfully',
        data: result
    });
});

// ------------------------------------------------------------
// POST /api/invoices/me/:id/send-rfce
// Fuerza el envío del RFCE (aunque el e-CF no se haya enviado)
// ------------------------------------------------------------
const sendMyInvoiceRfce = catchAsync(async (req, res) => {
    const reqInfo = { ip: req.ip, userAgent: req.get('user-agent') };

    const result = await invoicesService.sendMyInvoiceRfce(
        req.user.companyId,
        req.params.id,
        req.user,
        reqInfo
    );

    res.json({
        success: true,
        message: 'RFCE sent to DGII successfully',
        data: result
    });
});

// ------------------------------------------------------------
// GET /api/invoices/me/:id/dgii-status
// Consulta a DGII el estado actual (e-CF o RFCE según trackId)
// ------------------------------------------------------------
const getMyInvoiceDgiiStatus = catchAsync(async (req, res) => {
    const result = await invoicesService.getMyInvoiceDgiiStatus(
        req.user.companyId,
        req.params.id
    );

    res.json({
        success: true,
        message: 'OK',
        data: result
    });
});

module.exports = {
    listMyInvoices,
    getMyInvoiceById,
    createMyInvoice,
    updateMyInvoice,
    deleteMyInvoice,
    listAllInvoices,
    getInvoiceById,
    getMyInvoicePDF,
    getMyInvoiceXML,
    getMyInvoiceRFCEXML,
    signMyInvoice,
    sendMyInvoice,  
    sendMyInvoiceRfce,
    getMyInvoiceDgiiStatus
};

