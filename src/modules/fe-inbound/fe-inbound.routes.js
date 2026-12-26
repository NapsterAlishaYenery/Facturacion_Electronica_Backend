const express = require('express');
const router = express.Router();
const controller = require('./fe-inbound.controller');
const { feSeedLimiter, feInboundLimiter } = require('./fe-inbound.limiter');
const { uploadSignedSeed } = require('./fe-inbound.multer');


const rawXmlParser = express.raw({
    type: ['application/xml', 'text/xml'],
    limit: '10mb'
});

// Autenticación
router.get('/autenticacion/api/semilla', feSeedLimiter, controller.getSemilla);

router.post('/autenticacion/api/validacioncertificado',
    feSeedLimiter,
    uploadSignedSeed,
    rawXmlParser,
    controller.validarCertificado);

// Recepción e-CF
router.post(
    '/recepcion/api/ecf',
    feInboundLimiter,
    controller.requireInboundAuth,
    uploadSignedSeed,
    rawXmlParser,
    controller.recibirEcf
);

// Aprobación Comercial
router.post(
    '/aprobacioncomercial/api/ecf',
    feInboundLimiter,
    controller.requireInboundAuth,
    uploadSignedSeed,
    rawXmlParser,
    controller.aprobacionComercial
);

module.exports = router;
