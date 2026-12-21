// ============================================================
// Validaciones Joi para el módulo Approvals (ACECF)
// ============================================================

const Joi = require('joi');

// Nota: el XML llega vía multipart con multer, así que la validación
// del archivo la hace el fileFilter + un check de req.file en el service.
// Aquí solo validamos body/query/params.

// ------------------------------------------------------------
// POST /api/approvals/:id/approve
// ------------------------------------------------------------
const approveInboundSchema = Joi.object({
    estado: Joi.number().integer().valid(1, 2).required()
        .messages({
            'number.base': 'estado must be 1 (Aceptado) or 2 (Rechazado)',
            'any.only': 'estado must be 1 (Aceptado) or 2 (Rechazado)',
            'any.required': 'estado is required'
        }),
    motivoRechazo: Joi.string().max(250).allow(null, '')
        .when('estado', {
            is: 2,
            then: Joi.string().min(1).max(250).required()
                .messages({
                    'string.empty': 'motivoRechazo is required when estado=2',
                    'any.required': 'motivoRechazo is required when estado=2'
                })
        })
        .messages({
            'string.max': 'motivoRechazo cannot exceed 250 characters'
        }),
    // 🆕 Opcional: la fecha que manda DGII en el Excel de pruebas
    fechaHoraAprobacionComercial: Joi.string()
        .pattern(/^\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}$/)
        .optional()
        .allow(null, '')
        .messages({
            'string.pattern.base': 'fechaHoraAprobacionComercial must be DD-MM-YYYY HH:mm:ss'
        })
});

// ------------------------------------------------------------
// GET /api/approvals/:id y POST /api/approvals/:id/approve
// ------------------------------------------------------------
const inboundIdParamsSchema = Joi.object({
    id: Joi.string().uuid({ version: 'uuidv4' }).required()
        .messages({
            'string.guid': 'id must be a valid UUID',
            'any.required': 'id is required'
        })
});

// ------------------------------------------------------------
// GET /api/approvals (listado con paginación)
// ------------------------------------------------------------
const listInboundQuerySchema = Joi.object({
    status: Joi.string().valid('pending', 'approved', 'rejected', 'sent', 'failed'),
    tipoEcf: Joi.string().valid('31', '33', '34', '44', '45'),
    rncEmisor: Joi.string().pattern(/^\d{9}$|^\d{11}$/)
        .messages({ 'string.pattern.base': 'rncEmisor must be 9 or 11 digits' }),
    encf: Joi.string().pattern(/^[A-Za-z0-9]{9}$|^[A-Za-z0-9]{11}$|^[A-Za-z0-9]{13}$/)
        .messages({ 'string.pattern.base': 'encf must be 9, 11 or 13 alphanumeric chars' }),
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20)
});

module.exports = {
    approveInboundSchema,
    inboundIdParamsSchema,
    listInboundQuerySchema
};