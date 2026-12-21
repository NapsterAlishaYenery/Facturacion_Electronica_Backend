const express = require('express');
const router = express.Router();
const controller = require('./fe-inbound.controller');

const rawXmlParser = express.raw({
    type: ['application/xml', 'text/xml', '*/*'],
    limit: '10mb'
});

// Autenticación
router.get('/autenticacion/api/semilla', controller.getSemilla);
router.post('/autenticacion/api/validacioncertificado', rawXmlParser, controller.validarCertificado);

// Recepción e-CF
router.post(
    '/recepcion/api/ecf',
    controller.requireInboundAuth,
    rawXmlParser,
    controller.recibirEcf
);

// Aprobación Comercial
router.post(
    '/aprobacioncomercial/api/ecf',
    controller.requireInboundAuth,
    rawXmlParser,
    controller.aprobacionComercial
);

module.exports = router;
