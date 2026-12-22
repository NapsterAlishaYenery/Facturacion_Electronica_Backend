const service = require('./fe-inbound.service');
const { AppError } = require('../../shared/middlewares/error.middleware');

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

async function getSemilla(req, res, next) {
    try {
        const { xml } = service.buildSemillaXml();
        return res.status(200).type('application/xml').send(xml);
    } catch (err) {
        return next(err);
    }
}

async function validarCertificado(req, res, next) {
    try {
        const rawXml = extractRawXml(req);
        if (!rawXml.trim()) {
            throw new AppError('Signed seed XML is required', 400, 'EMPTY_SEED_XML');
        }

        const secret = process.env.FE_INBOUND_JWT_SECRET || process.env.JWT_SECRET;
        if (!secret) {
            throw new AppError(
                'FE_INBOUND_JWT_SECRET or JWT_SECRET is not configured',
                500,
                'MISSING_JWT_SECRET'
            );
        }

        const auth = await service.validateSignedSeedAndIssueToken(rawXml);
        return res.status(200).json({
            success: true,
            ...auth
        });
    } catch (err) {
        if (err instanceof AppError) {
            return next(err);
        }
        if (err.statusCode) {
            return next(
                new AppError(
                    err.message || 'Error validating certificate',
                    err.statusCode,
                    err.statusCode === 401 ? 'INVALID_SEED' : 'SEED_VALIDATION_ERROR'
                )
            );
        }
        return next(err);
    }
}

function requireInboundAuth(req, res, next) {
    const payload = service.verifyBearerToken(req.headers.authorization);
    if (!payload) {
        return next(new AppError('Invalid or missing bearer token', 401, 'FE_UNAUTHORIZED'));
    }
    req.feInboundAuth = payload;
    return next();
}

async function recibirEcf(req, res, next) {
    try {
        const rawXml = extractRawXml(req);
        if (!rawXml.trim()) {
            const result = await service.processRecepcionEcf('');
            return res.status(result.httpStatus).type('application/xml').send(result.xml);
        }

        const result = await service.processRecepcionEcf(rawXml);
        return res.status(result.httpStatus).type('application/xml').send(result.xml);
    } catch (err) {
        return next(err);
    }
}

async function aprobacionComercial(req, res, next) {
    try {
        const rawXml = extractRawXml(req);
        const result = await service.processAprobacionComercial(rawXml);
        return res.status(result.httpStatus).type('application/xml').send(result.xml);
    } catch (err) {
        return next(err);
    }
}

module.exports = {
    getSemilla,
    validarCertificado,
    requireInboundAuth,
    recibirEcf,
    aprobacionComercial
};
