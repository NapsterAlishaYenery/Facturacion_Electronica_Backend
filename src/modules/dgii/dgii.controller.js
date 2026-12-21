// ============================================================
// Controlador DGII — endpoints de diagnóstico y gestión de token
// No expone operaciones de negocio (esas viven en approvals, invoices, etc.)
// ============================================================

const catchAsync = require('../../shared/utils/catchAsync');
const dgiiService = require('./dgii.service');
const { Company } = require('../../models');
const { AppError } = require('../../shared/middlewares/error.middleware');

// GET /api/dgii/ping — health check público
const ping = (req, res) => {
    res.json({ module: 'dgii', status: 'ok', ready: true });
};

// GET /api/dgii/status
// ¿La empresa actual tiene token válido? ¿Cuándo expira?
// NO llama a DGII: solo lee caché (memoria + DB).
const getStatus = catchAsync(async (req, res) => {
    const company = await Company.findByPk(req.user.companyId);
    if (!company) throw new AppError('Company not found', 404, 'COMPANY_NOT_FOUND');

    const status = await dgiiService.getAuthStatus(company);

    res.json({
        success: true,
        message: 'OK',
        data: {
            environment: company.dgiiEnvironment,
            auth: status
        }
    });
});

// POST /api/dgii/token/refresh
// Fuerza un nuevo token llamando a DGII (semilla → firmar → validar)
const refreshToken = catchAsync(async (req, res) => {
    const company = await Company.findByPk(req.user.companyId);
    if (!company) throw new AppError('Company not found', 404, 'COMPANY_NOT_FOUND');

    const fresh = await dgiiService.forceRefreshToken(company);

    res.json({
        success: true,
        message: 'DGII token refreshed successfully',
        data: {
            token: fresh.token,
            issuedAt: fresh.issuedAt,
            expiresAt: fresh.expiresAt,
            expiresInSeconds: Math.floor((fresh.expiresAt.getTime() - Date.now()) / 1000)
        }
    });
});

module.exports = {
    ping,
    getStatus,
    refreshToken
};