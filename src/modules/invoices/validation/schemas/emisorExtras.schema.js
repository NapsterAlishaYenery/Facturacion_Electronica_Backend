const Joi = require('joi');

// Emisor — campos que viven en Invoice (no en Company)
const emisorExtrasSchema = Joi.object({
    codigoVendedor: Joi.string().max(60).optional().allow(null, ''),
    numeroFacturaInterna: Joi.string().max(20).optional().allow(null, ''),
    numeroPedidoInterno: Joi.string().pattern(/^\d{1,20}$/).optional().allow(null, '')  // 🆕 solo dígitos
        .messages({
            'string.pattern.base': 'numeroPedidoInterno must be numeric (digits 0-9 only, max 20 chars)'
        }),
    zonaVenta: Joi.string().max(20).optional().allow(null, ''),
    rutaVenta: Joi.string().max(20).optional().allow(null, ''),
    informacionAdicionalEmisor: Joi.string().max(250).optional().allow(null, '')
});

module.exports = { emisorExtrasSchema };