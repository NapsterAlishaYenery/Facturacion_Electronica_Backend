// ============================================================
// Controlador de Approvals (ACECF)
// ============================================================

const approvalsService = require('./approvals.service');
const catchAsync = require('../../shared/utils/catchAsync');

// POST /api/approvals/inbound
const receiveInboundEcf = catchAsync(async (req, res) => {
    if (!req.file || !req.file.buffer) {
        return res.status(400).json({
            success: false,
            message: 'XML file is required (form-data field "xml")',
            code: 'XML_FILE_REQUIRED'
        });
    }

    const xmlContent = req.file.buffer.toString('utf8');

    const reqInfo = {
        ip: req.ip,
        userAgent: req.get('user-agent')
    };

    const record = await approvalsService.receiveInboundEcf(
        req.user.companyId,
        xmlContent,
        req.user,
        reqInfo
    );

    res.status(201).json({
        success: true,
        message: 'Inbound e-CF received successfully',
        data: { inboundEcf: record }
    });
});

// GET /api/approvals
const listInboundEcfs = catchAsync(async (req, res) => {
    const result = await approvalsService.listInboundEcfs(
        req.user.companyId,
        req.validated.query
    );

    res.json({
        success: true,
        message: 'OK',
        data: {
            inboundEcfs: result.items,
            pagination: result.pagination
        }
    });
});

// GET /api/approvals/:id
const getInboundEcfById = catchAsync(async (req, res) => {
    const record = await approvalsService.getInboundEcfById(
        req.user.companyId,
        req.validated.params.id
    );

    res.json({
        success: true,
        message: 'OK',
        data: { inboundEcf: record }
    });
});

// POST /api/approvals/:id/approve
const approveInboundEcf = catchAsync(async (req, res) => {
    const reqInfo = {
        ip: req.ip,
        userAgent: req.get('user-agent')
    };

    // El validate middleware para body hace req.body = value (no req.validated.body)
    // Los params sí van a req.validated.params
    const { estado, motivoRechazo, fechaHoraAprobacionComercial } = req.body;

    const record = await approvalsService.approveInboundEcf(
        req.user.companyId,
        req.validated.params.id,
        estado,
        motivoRechazo,
        fechaHoraAprobacionComercial,
        req.user,
        reqInfo
    );

    res.json({
        success: true,
        message: record.status === 'rejected'
            ? 'Inbound e-CF rejected and ACECF sent to DGII'
            : record.status === 'failed'
                ? 'Decision saved but DGII send failed (retryable)'
                : 'Inbound e-CF approved and ACECF sent to DGII',
        data: { inboundEcf: record }
    });
});

// GET /api/approvals/:id/status
const pollApprovalStatus = catchAsync(async (req, res) => {
    const record = await approvalsService.pollApprovalStatus(
        req.user.companyId,
        req.validated.params.id
    );

    res.json({
        success: true,
        message: 'OK',
        data: { inboundEcf: record }
    });
});

module.exports = {
    receiveInboundEcf,
    listInboundEcfs,
    getInboundEcfById,
    approveInboundEcf,
    pollApprovalStatus
};