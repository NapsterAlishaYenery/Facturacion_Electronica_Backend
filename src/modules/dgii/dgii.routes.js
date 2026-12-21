const express = require('express');
const router = express.Router();


const authMiddleware = require('../../shared/middlewares/auth.middleware');
const roleMiddleware = require('../../shared/middlewares/role.middleware');
const { writeLimiter, readLimiter } = require('../../shared/middlewares/rateLimit.middleware');

const controller = require('./dgii.controller');

// Health check (sin auth)
router.get('/ping', controller.ping);

// Estado del token (company_admin)
router.get('/status',
    authMiddleware,
    roleMiddleware('company_admin'),
    readLimiter,
    controller.getStatus
);

// Refresh forzado (company_admin) — limitador de escritura
// porque consume cuota de DGII
router.post('/token/refresh',
    authMiddleware,
    roleMiddleware('company_admin'),
    writeLimiter,
    controller.refreshToken
);

module.exports = router;