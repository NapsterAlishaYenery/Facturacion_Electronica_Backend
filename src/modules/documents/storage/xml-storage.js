// ============================================================
// Storage de XML en disco
// Solo se guarda el XML FIRMADO (respaldo legal DGII 10 años).
// Estructura: uploads/xml/{companyId}/{year}/{month}/{ncf}.xml
// ============================================================

const fs = require('fs').promises;
const path = require('path');

function getBasePath() {
    return process.env.UPLOADS_XML_PATH || 'uploads/xml';
}

function buildXMLPath(invoice, companyRnc) {
    const basePath = getBasePath();
    const issuedDate = new Date(invoice.issuedAt);
    const year = issuedDate.getUTCFullYear();
    const month = String(issuedDate.getUTCMonth() + 1).padStart(2, '0');

    return path.join(
        basePath,
        String(invoice.companyId),
        String(year),
        month,
        `${companyRnc}${invoice.ncf}.xml`   // ← RNC + NCF
    );
}

async function ensureDirectory(dirPath) {
    await fs.mkdir(dirPath, { recursive: true });
}

/**
 * Guarda el XML firmado en disco (sobrescribe si existe).
 * @param {Invoice} invoice
 * @param {string} xmlSigned - XML firmado
 * @returns {Promise<string>} ruta absoluta
 */
async function saveSignedXMLToDisk(invoice, xmlSigned, companyRnc) {
    if (!xmlSigned) {
        throw new Error('saveSignedXMLToDisk: xmlSigned is required');
    }
    if (!companyRnc) {
        throw new Error('companyRnc is required');
    }
    const fullPath = buildXMLPath(invoice, companyRnc);
    await ensureDirectory(path.dirname(fullPath));
    await fs.writeFile(fullPath, xmlSigned, 'utf8');
    return fullPath;
}

/**
 * Lee el XML firmado del disco. Si no existe, retorna null.
 */
async function readSignedXMLFromDisk(invoice) {
    try {
        const fullPath = buildXMLPath(invoice);
        return await fs.readFile(fullPath, 'utf8');
    } catch (err) {
        if (err.code === 'ENOENT') return null;
        throw err;
    }
}

/**
 * Borra el XML del disco (si existe).
 */
async function deleteXMLFromDisk(invoice) {
    try {
        const fullPath = buildXMLPath(invoice);
        await fs.unlink(fullPath);
        return true;
    } catch (err) {
        if (err.code === 'ENOENT') return false;
        throw err;
    }
}

async function xmlExists(invoice) {
    try {
        const fullPath = buildXMLPath(invoice);
        await fs.access(fullPath);
        return true;
    } catch {
        return false;
    }
}

// Aliases para compatibilidad con código viejo
const saveXMLToDisk = saveSignedXMLToDisk;
const readXMLFromDisk = readSignedXMLFromDisk;

module.exports = {
    buildXMLPath,
    saveSignedXMLToDisk,
    readSignedXMLFromDisk,
    deleteXMLFromDisk,
    xmlExists,
    // Aliases
    saveXMLToDisk,
    readXMLFromDisk
};