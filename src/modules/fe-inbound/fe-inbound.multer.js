// src/modules/fe-inbound/fe-inbound.multer.js
const multer = require('multer');

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 1024 * 1024 }, // 1MB — suficiente para semilla firmada
    fileFilter: (req, file, cb) => {
        const okByName = /\.xml$/i.test(file.originalname || '');
        const okByMime = ['application/xml', 'text/xml', 'application/octet-stream']
            .includes(file.mimetype);
        if (okByName || okByMime) return cb(null, true);
        cb(new Error(`Tipo de archivo no permitido: ${file.mimetype}`));
    }
});

// Acepta multipart con campo 'xml' O 'file' (uno solo)
const uploadSignedSeed = upload.fields([
    { name: 'xml', maxCount: 1 },
    { name: 'file', maxCount: 1 }
]);

module.exports = { uploadSignedSeed };