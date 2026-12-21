// ============================================================
// Módulo de firma: orquestador (v2.0 con dgii-ecf)
// Un firmador por tipo de documento. Cada uno valida su root.
//
// Tipos soportados:
//   - signInvoiceXml  → <ECF> o <RFCE>  (agrega FechaHoraFirma si es ECF)
//   - signAcecfXml    → <ACECF>         (raw, sin campos extra)
//   - signSemillaXml  → <SemillaModel>  (raw, sin campos extra)
//
// ⚠️ NOTA: este archivo ya NO usa xml-crypto. Todo el firmado se delega
// a dgii-ecf a través de ./dgii-signer-2.0.js
// ============================================================
const { loadCompanyCertificate } = require('./certificate-loader');
const {
    setFechaHoraFirma,
    formatDgiDate,
    extractSecurityCodeFromSignedXml,
    isXmlSigned
} = require('./xml-signer');

// Firmador v2.0 (basado en dgii-ecf)
const { signXmlWithDgiiEcf } = require('./dgii-signer-2.0');

// ------------------------------------------------------------
// Helper interno: firma un XML raw sin modificar su contenido
// NO agrega <FechaHoraFirma>, NO agrega <CodigoSeguridadeCF>
// Valida que el root coincida con expectedRoot.
// ------------------------------------------------------------
async function _signRawXml(xmlUnsigned, company, expectedRoot) {
    if (!xmlUnsigned || typeof xmlUnsigned !== 'string') {
        throw new Error(`sign(${expectedRoot}): xml is required`);
    }
    if (isXmlSigned(xmlUnsigned)) {
        throw new Error('XML is already signed');
    }

    const rootMatch = xmlUnsigned.match(/<([A-Za-z][A-Za-z0-9_:]*)[\s>]/);
    if (!rootMatch) {
        throw new Error(`sign(${expectedRoot}): cannot detect root element`);
    }
    if (rootMatch[1] !== expectedRoot) {
        throw new Error(
            `sign(${expectedRoot}): expected root <${expectedRoot}>, got <${rootMatch[1]}>`
        );
    }

    // Delegamos todo el firmado a dgii-ecf
    const xmlSigned = await signXmlWithDgiiEcf(xmlUnsigned, company, expectedRoot);

    return { xmlSigned, signedAt: new Date() };
}

/**
 * Firma un XML de e-CF o RFCE.
 * - ECF: inserta <FechaHoraFirma> antes de firmar.
 * - RFCE: NO inserta <FechaHoraFirma> (ya trae <CodigoSeguridadeCF>).
 */
async function signInvoiceXml(xmlUnsigned, company) {
    if (!xmlUnsigned || typeof xmlUnsigned !== 'string') {
        throw new Error('signInvoiceXml: xmlUnsigned is required');
    }
    if (isXmlSigned(xmlUnsigned)) {
        throw new Error('XML is already signed');
    }

    const isRfce = /<RFCE[\s>]/.test(xmlUnsigned);
    const rootTag = isRfce ? 'RFCE' : 'ECF';

    const signedAt = new Date();
    const fechaHoraFirma = formatDgiDate(signedAt);

    let xmlToSign = xmlUnsigned;
    if (!isRfce) {
        xmlToSign = setFechaHoraFirma(xmlUnsigned, fechaHoraFirma);
    }

    // Delegamos el firmado a dgii-ecf (rootTag = 'ECF' o 'RFCE')
    const xmlSigned = await signXmlWithDgiiEcf(xmlToSign, company, rootTag);

    // Extraemos el código de seguridad (primeros 6 chars del SignatureValue)
    const securityCode = extractSecurityCodeFromSignedXml(xmlSigned);

    return {
        xmlSigned,
        fechaHoraFirma: isRfce ? null : fechaHoraFirma,
        securityCode,
        signedAt,
        isRfce
    };
}

/**
 * Firma un ACECF (Aprobación Comercial).
 * Root esperado: <ACECF>
 */
async function signAcecfXml(acecfXml, company) {
    return _signRawXml(acecfXml, company, 'ACECF');
}

/**
 * Firma la semilla DGII (autenticación).
 * Root esperado: <SemillaModel>
 */
async function signSemillaXml(semillaXml, company) {
    return _signRawXml(semillaXml, company, 'SemillaModel');
}

module.exports = {
    signInvoiceXml,
    signAcecfXml,
    signSemillaXml,
    loadCompanyCertificate,
    // Re-export helpers (por compatibilidad con tests existentes)
    setFechaHoraFirma,
    formatDgiDate,
    extractSecurityCodeFromSignedXml,
    isXmlSigned
};