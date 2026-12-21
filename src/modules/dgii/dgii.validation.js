// ============================================================
// Validaciones del módulo DGII
// ============================================================

const Joi = require('joi');

// No hay body/query en refresh (solo auth del usuario)
// No hay body/query en status
// Endpoints reservados por si se agregan en el futuro:

const trackIdQuerySchema = Joi.object({
    trackId: Joi.string().max(50).required()
        .messages({
            'string.base': 'trackId must be a string',
            'any.required': 'trackId is required'
        })
});

module.exports = {
    trackIdQuerySchema
};