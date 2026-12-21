// ============================================================
// Rutas del módulo invoices
// Fase 3 - Step 10.0: Solo estructura base y health check
// ============================================================

const express = require('express');
const router = express.Router();

// Middlewares (se usarán cuando se implementen los endpoints)
const authMiddleware = require('../../shared/middlewares/auth.middleware');
const roleMiddleware = require('../../shared/middlewares/role.middleware');
const validate = require('../../shared/middlewares/validate.middleware');
const {
    writeLimiter,
    readLimiter
} = require('../../shared/middlewares/rateLimit.middleware');

// Validaciones
const {
    listInvoicesQuerySchema,
    createInvoiceSchema,
    updateInvoiceSchema,
    listAllInvoicesQuerySchema,
    downloadPDFQuerySchema,
    downloadXMLQuerySchema,
    downloadRFCEQuerySchema,
    invoiceIdParamsSchema
} = require('./invoices.validation');

// Controlador
const invoicesController = require('./invoices.controller');


// ============================================================
// Health check del módulo
// ============================================================
router.get('/ping', (req, res) => {
    res.json({
        module: 'invoices',
        status: 'ok',
        ready: false,
        message: 'Module mounted. Endpoints pending implementation.'
    });
});

// ============================================================
// Rutas de company_admin (MI EMPRESA)
// ============================================================

// GET /api/invoices/me — Listar mis facturas
router.get('/me',
    authMiddleware,
    roleMiddleware('company_admin'),
    readLimiter,
    validate(listInvoicesQuerySchema, 'query'),
    invoicesController.listMyInvoices
);

// POST /api/invoices/me — Crear factura (draft)
router.post('/me',
    authMiddleware,
    roleMiddleware('company_admin'),
    writeLimiter,
    validate(createInvoiceSchema),
    invoicesController.createMyInvoice
);

// ============================================================
// Acciones sobre una factura específica (/me/:id/...)
// IMPORTANTE: las rutas más específicas van ANTES que /me/:id
// ============================================================

// Firmar una factura (solo drafts)
router.post(
    '/me/:id/sign',
    authMiddleware,
    roleMiddleware('company_admin'),
    writeLimiter,
    validate(invoiceIdParamsSchema, 'params'),
    invoicesController.signMyInvoice
);

// Enviar e-CF (o RFCE si es tipo 32 < 250K) a DGII
router.post(
    '/me/:id/send',
    authMiddleware,
    roleMiddleware('company_admin'),
    writeLimiter,
    validate(invoiceIdParamsSchema, 'params'),
    invoicesController.sendMyInvoice
);

// Enviar RFCE explícitamente (aunque el e-CF no se haya enviado)
router.post(
    '/me/:id/send-rfce',
    authMiddleware,
    roleMiddleware('company_admin'),
    writeLimiter,
    validate(invoiceIdParamsSchema, 'params'),
    invoicesController.sendMyInvoiceRfce
);

// Consultar estado en DGII (trackId → accepted/rejected/in_process)
router.get(
    '/me/:id/dgii-status',
    authMiddleware,
    roleMiddleware('company_admin'),
    readLimiter,
    validate(invoiceIdParamsSchema, 'params'),
    invoicesController.getMyInvoiceDgiiStatus
);


// GET /api/invoices/me/:id/pdf?format=a4|ticket|half — Descargar PDF
router.get('/me/:id/pdf',
    authMiddleware,
    roleMiddleware('company_admin'),
    readLimiter,
    validate(downloadPDFQuerySchema, 'query'),
    invoicesController.getMyInvoicePDF
);

// GET /api/invoices/me/:id/xml?type=unsigned|signed — Descargar XML
router.get('/me/:id/xml',
    authMiddleware,
    roleMiddleware('company_admin'),
    readLimiter,
    validate(downloadXMLQuerySchema, 'query'),
    invoicesController.getMyInvoiceXML
);

// GET /api/invoices/me/:id/xml/rfce?type=unsigned|signed — Descargar XML del RFCE
router.get('/me/:id/xml/rfce',
    authMiddleware,
    roleMiddleware('company_admin'),
    readLimiter,
    validate(downloadRFCEQuerySchema, 'query'),
    invoicesController.getMyInvoiceRFCEXML
);



// GET /api/invoices/me/:id — Ver una específica
router.get('/me/:id',
    authMiddleware,
    roleMiddleware('company_admin'),
    readLimiter,
    invoicesController.getMyInvoiceById
);

router.patch('/me/:id',
    authMiddleware,
    roleMiddleware('company_admin'),
    writeLimiter,
    validate(updateInvoiceSchema),
    invoicesController.updateMyInvoice
);

router.delete('/me/:id',
    authMiddleware,
    roleMiddleware('company_admin'),
    writeLimiter,
    invoicesController.deleteMyInvoice
);

// ============================================================
// Rutas de admin (TODAS las empresas)
// ============================================================

// GET /api/invoices — Listar todas
router.get('/',
    authMiddleware,
    roleMiddleware('admin'),
    readLimiter,
    validate(listAllInvoicesQuerySchema, 'query'),
    invoicesController.listAllInvoices
);

// GET /api/invoices/:id — Ver una específica (cualquier empresa)
router.get('/:id',
    authMiddleware,
    roleMiddleware('admin'),
    readLimiter,
    invoicesController.getInvoiceById
);



module.exports = router;
