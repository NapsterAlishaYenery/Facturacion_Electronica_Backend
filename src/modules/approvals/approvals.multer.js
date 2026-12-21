// ============================================================
// Multer para subida de XML de e-CF entrante
// - memoryStorage: el XML se parsea en memoria, nunca toca disco
// - 5MB máximo (suficiente para e-CF con miles de líneas)
// - Solo .xml
// ============================================================

const multer = require('multer');
const path = require('path');
const { AppError } = require('../../shared/middlewares/error.middleware');

const MAX_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
const ALLOWED_EXTENSIONS = ['.xml'];
const ALLOWED_MIMETYPES = [
    'application/xml',
    'text/xml',
    'application/octet-stream' // algunos navegadores no reportan bien .xml
];

function fileFilter(req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();

    if (!ALLOWED_EXTENSIONS.includes(ext)) {
        return cb(new AppError(
            `Invalid file extension "${ext}". Only .xml is allowed.`,
            400,
            'INBOUND_INVALID_EXTENSION'
        ));
    }

    if (!ALLOWED_MIMETYPES.includes(file.mimetype)) {
        return cb(new AppError(
            `Invalid file mimetype "${file.mimetype}".`,
            400,
            'INBOUND_INVALID_MIMETYPE'
        ));
    }

    cb(null, true);
}

const uploadInboundXml = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_SIZE_BYTES },
    fileFilter
}).single('xml'); // form-data field name: "xml"

module.exports = { uploadInboundXml };