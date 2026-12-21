// ============================================================
// Rutas del módulo Approvals (ACECF)
// ============================================================

const express = require('express');
const router = express.Router();

const authMiddleware = require('../../shared/middlewares/auth.middleware');
const roleMiddleware = require('../../shared/middlewares/role.middleware');
const validate = require('../../shared/middlewares/validate.middleware');
const { writeLimiter, readLimiter } = require('../../shared/middlewares/rateLimit.middleware');

const { uploadInboundXml } = require('./approvals.multer');
const {
    approveInboundSchema,
    inboundIdParamsSchema,
    listInboundQuerySchema
} = require('./approvals.validation');

const approvalsController = require('./approvals.controller');

// Health check
router.get('/ping', (req, res) => {
    res.json({ module: 'approvals', status: 'ok', ready: true });
});

// POST /api/approvals/inbound
router.post('/inbound',
    authMiddleware,
    roleMiddleware('company_admin'),
    writeLimiter,
    uploadInboundXml,
    approvalsController.receiveInboundEcf
);

// GET /api/approvals
router.get('/',
    authMiddleware,
    roleMiddleware('company_admin'),
    readLimiter,
    validate(listInboundQuerySchema, 'query'),
    approvalsController.listInboundEcfs
);

// GET /api/approvals/:id
router.get('/:id',
    authMiddleware,
    roleMiddleware('company_admin'),
    readLimiter,
    validate(inboundIdParamsSchema, 'params'),
    approvalsController.getInboundEcfById
);

// POST /api/approvals/:id/approve
router.post('/:id/approve',
    authMiddleware,
    roleMiddleware('company_admin'),
    writeLimiter,
    validate(inboundIdParamsSchema, 'params'),
    validate(approveInboundSchema, 'body'),
    approvalsController.approveInboundEcf
);

// GET /api/approvals/:id/status
router.get('/:id/status',
    authMiddleware,
    roleMiddleware('company_admin'),
    readLimiter,
    validate(inboundIdParamsSchema, 'params'),
    approvalsController.pollApprovalStatus
);

module.exports = router;