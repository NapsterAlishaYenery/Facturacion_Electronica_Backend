// src/modules/fe-inbound/fe-inbound.controller.js
const service = require('./fe-inbound.service');
const { AppError } = require('../../shared/middlewares/error.middleware');
const catchAsync = require('../../shared/utils/catchAsync');

function getClientIp(req) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.length) return xff.split(',')[0].trim();
    return req.ip || null;
}

function extractRawXml(req) {
    // 🔵 NUEVO: multer .fields() → req.files = { xml: [file], file: [file] }
    if (req.files && typeof req.files === 'object') {
        const fromXml = req.files.xml && req.files.xml[0];
        const fromFile = req.files.file && req.files.file[0];
        const f = fromXml || fromFile;
        if (f && f.buffer) return f.buffer.toString('utf8');
    }
    // multer .single() (por si algún día lo cambias)
    if (req.file && req.file.buffer) return req.file.buffer.toString('utf8');
    // application/xml directo
    if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
    if (typeof req.body === 'string') return req.body;
    // multipart con xml como TEXTO (no archivo)
    if (req.body && typeof req.body.xml === 'string') return req.body.xml;
    return '';
}

function toAppError(err, fallbackCode = 'SEED_VALIDATION_ERROR') {
    if (err instanceof AppError) return err;
    if (err.statusCode) {
        return new AppError(err.message, err.statusCode, err.code || fallbackCode);
    }
    return null;
}

const getSemilla = catchAsync(async (req, res) => {
    const { xml } = await service.buildSemillaXml({ ip: getClientIp(req) });
    return res.status(200).type('application/xml; charset=utf-8').send(xml);
});

const validarCertificado = catchAsync(async (req, res) => {
    const rawXml = extractRawXml(req);
    if (!rawXml.trim()) {
        throw new AppError('Signed seed XML is required', 400, 'EMPTY_SEED_XML');
    }

    const auth = await service.validateSignedSeedAndIssueToken(rawXml, {
        ip: getClientIp(req)
    });

    return res.status(200).json({ success: true, ...auth });
});

function requireInboundAuth(req, res, next) {
    const payload = service.verifyBearerToken(req.headers.authorization);
    if (!payload) {
        return next(new AppError('Invalid or missing bearer token', 401, 'FE_UNAUTHORIZED'));
    }
    req.feInboundAuth = payload;
    return next();
}

const recibirEcf = catchAsync(async (req, res) => {
    const rawXml = extractRawXml(req);
    const result = await service.processRecepcionEcf(rawXml, {
        auth: req.feInboundAuth,
        ip: getClientIp(req),
        userAgent: req.headers['user-agent'] || null
    });
    return res.status(result.httpStatus).type('application/xml; charset=utf-8').send(result.xml);
});

const aprobacionComercial = catchAsync(async (req, res) => {
    const rawXml = extractRawXml(req);
    const result = await service.processAprobacionComercial(rawXml, {
        auth: req.feInboundAuth,
        ip: getClientIp(req),
        userAgent: req.headers['user-agent'] || null
    });
    return res.status(result.httpStatus).type('application/xml; charset=utf-8').send(result.xml);
});

module.exports = {
    getSemilla,
    validarCertificado,
    requireInboundAuth,
    recibirEcf,
    aprobacionComercial
};