const service = require('./fe-inbound.service');

function extractRawXml(req) {
    if (req.file && req.file.buffer) {
        return req.file.buffer.toString('utf8');
    }
    if (Buffer.isBuffer(req.body)) {
        return req.body.toString('utf8');
    }
    if (typeof req.body === 'string') {
        return req.body;
    }
    if (req.body && typeof req.body.xml === 'string') {
        return req.body.xml;
    }
    return '';
}

async function getSemilla(req, res) {
    const { xml } = service.buildSemillaXml();
    res.status(200).type('application/xml').send(xml);
}

async function validarCertificado(req, res) {
    try {
        const rawXml = extractRawXml(req);
        const auth = await service.validateSignedSeedAndIssueToken(rawXml);
        return res.status(200).json(auth);
    } catch (err) {
        return res.status(err.statusCode || 400).json({
            error: err.message || 'Error validando certificado'
        });
    }
}

function requireInboundAuth(req, res, next) {
    const payload = service.verifyBearerToken(req.headers.authorization);
    if (!payload) {
        return res.status(401).json({ error: 'Token inválido o ausente' });
    }
    req.feInboundAuth = payload;
    return next();
}

async function recibirEcf(req, res) {
    const rawXml = extractRawXml(req);
    const result = await service.processRecepcionEcf(rawXml);
    return res.status(result.httpStatus).type('application/xml').send(result.xml);
}

async function aprobacionComercial(req, res) {
    const rawXml = extractRawXml(req);
    const result = await service.processAprobacionComercial(rawXml);
    return res.status(result.httpStatus).type('application/xml').send(result.xml);
}

module.exports = {
    getSemilla,
    validarCertificado,
    requireInboundAuth,
    recibirEcf,
    aprobacionComercial
};
