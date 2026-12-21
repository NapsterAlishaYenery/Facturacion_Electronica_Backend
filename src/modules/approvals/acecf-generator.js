// ============================================================
// Generador de XML ACECF (Aprobación Comercial de e-CF)
// XSD oficial DGII v1.0 — <ACECF>
// ============================================================

const path = require('path');
const fs = require('fs');

const {
    escapeXMLSpecialChars: esc,
    removeEmptyTags,
    fmtDate,
    fmtDateTime
} = require('../invoices/ecf/xml-generator');

const { ACECF_VERSION, ACECF_ESTADO } = require('./approvals.constants');

// ------------------------------------------------------------
// Helpers internos
// ------------------------------------------------------------
function fmtMoney(num) {
    return Number(num || 0).toFixed(2);
}

function assert(condition, message) {
    if (!condition) throw new Error(`ACECF: ${message}`);
}

// ------------------------------------------------------------
// Validaciones de contrato (defensivas, antes de generar XML)
// ------------------------------------------------------------
function validateInput(data) {
    const {
        rncEmisor, encf, fechaEmision, montoTotal,
        rncComprador, estado, detalleMotivoRechazo,
        fechaHoraAprobacionComercial
    } = data;

    assert(rncEmisor && /^\d{9}$|^\d{11}$/.test(String(rncEmisor)),
        'RNCEmisor must be 9 or 11 digits');
    assert(encf && /^[A-Za-z0-9]{9}$|^[A-Za-z0-9]{11}$|^[A-Za-z0-9]{13}$/.test(String(encf)),
        'eNCF must be 9, 11 or 13 alphanumeric chars');
    assert(fechaEmision, 'fechaEmision is required');
    assert(montoTotal !== undefined && montoTotal !== null && !Number.isNaN(Number(montoTotal)),
        'montoTotal is required');
    assert(rncComprador && /^\d{9}$|^\d{11}$/.test(String(rncComprador)),
        'RNCComprador must be 9 or 11 digits');

    const estadoNum = Number(estado);
    assert([ACECF_ESTADO.ACEPTADO, ACECF_ESTADO.RECHAZADO].includes(estadoNum),
        'estado must be 1 (Aceptado) or 2 (Rechazado)');

    if (estadoNum === ACECF_ESTADO.RECHAZADO) {
        assert(detalleMotivoRechazo && String(detalleMotivoRechazo).trim().length > 0,
            'detalleMotivoRechazo is required when estado=2');
        assert(String(detalleMotivoRechazo).length <= 250,
            'detalleMotivoRechazo cannot exceed 250 chars');
    }

    assert(fechaHoraAprobacionComercial, 'fechaHoraAprobacionComercial is required');
}

// ------------------------------------------------------------
// Generador principal
// ------------------------------------------------------------
/**
 * Genera el XML del ACECF SIN firmar, con el orden exacto del XSD oficial.
 *
 * @param {object} data
 * @param {string} data.rncEmisor
 * @param {string} data.encf
 * @param {Date|string} data.fechaEmision          - Fecha del e-CF original
 * @param {number} data.montoTotal
 * @param {string} data.rncComprador
 * @param {1|2} data.estado                         - 1=Aceptado, 2=Rechazado
 * @param {string} [data.detalleMotivoRechazo]     - requerido si estado=2
 * @param {Date} data.fechaHoraAprobacionComercial - momento de la decisión
 * @returns {string} XML del ACECF
 */
function generateACECF(data) {
    validateInput(data);

    const estadoNum = Number(data.estado);
    const motivoXml = estadoNum === ACECF_ESTADO.RECHAZADO
        ? `<DetalleMotivoRechazo>${esc(data.detalleMotivoRechazo)}</DetalleMotivoRechazo>`
        : '';

    // ORDEN ESTRICTO según <xs:sequence> del XSD:
    //   Version → RNCEmisor → eNCF → FechaEmision → MontoTotal
    //   → RNCComprador → Estado → DetalleMotivoRechazo? → FechaHoraAprobacionComercial
    let xml = `<?xml version="1.0" encoding="utf-8"?>
<ACECF>
  <DetalleAprobacionComercial>
    <Version>${ACECF_VERSION}</Version>
    <RNCEmisor>${esc(data.rncEmisor)}</RNCEmisor>
    <eNCF>${esc(data.encf)}</eNCF>
    <FechaEmision>${fmtDate(data.fechaEmision)}</FechaEmision>
    <MontoTotal>${fmtMoney(data.montoTotal)}</MontoTotal>
    <RNCComprador>${esc(data.rncComprador)}</RNCComprador>
    <Estado>${estadoNum}</Estado>
    ${motivoXml}
    <FechaHoraAprobacionComercial>${fmtDateTime(data.fechaHoraAprobacionComercial)}</FechaHoraAprobacionComercial>
  </DetalleAprobacionComercial>
</ACECF>`;

    return removeEmptyTags(xml);
}

// ------------------------------------------------------------
// Validación opcional contra el XSD oficial (si está presente)
// ------------------------------------------------------------
const ACECF_XSD_PATH = 'docs/dgii/xsd/acecf/ACECF v.1.0.xsd';
let _xsdCache = null;
let _libxml = null;

function getLibxml() {
    if (_libxml) return _libxml;
    try { _libxml = require('libxmljs2'); return _libxml; }
    catch (e) { _libxml = require('libxmljs5'); return _libxml; }
}

function loadAcecfXsd() {
    if (_xsdCache) return _xsdCache;
    const fullPath = path.resolve(process.cwd(), ACECF_XSD_PATH);
    if (!fs.existsSync(fullPath)) throw new Error(`ACECF XSD not found: ${fullPath}`);
    const libxml = getLibxml();
    const raw = fs.readFileSync(fullPath);
    const hasBOM = raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf;
    const content = hasBOM ? raw.toString('utf8').replace(/^\uFEFF/, '') : raw.toString('utf8');
    _xsdCache = libxml.parseXml(content);
    return _xsdCache;
}

function validateAcecfAgainstXSD(xml) {
    let libxml;
    try { libxml = getLibxml(); }
    catch { return { valid: false, skipped: true, errors: ['libxmljs2/5 not installed'] }; }

    let xmlDoc;
    try { xmlDoc = libxml.parseXml(xml); }
    catch (e) { return { valid: false, errors: [`XML parse error: ${e.message}`] }; }

    let xsdDoc;
    try { xsdDoc = loadAcecfXsd(); }
    catch (e) { return { valid: false, errors: [`XSD load error: ${e.message}`] }; }

    const isValid = xmlDoc.validate(xsdDoc);
    const errors = isValid ? [] : xmlDoc.validationErrors.map(e => (e.message || '').trim());
    return { valid: isValid, errors };
}

function clearAcecfXsdCache() { _xsdCache = null; }

module.exports = {
    generateACECF,
    validateAcecfAgainstXSD,
    clearAcecfXsdCache
};