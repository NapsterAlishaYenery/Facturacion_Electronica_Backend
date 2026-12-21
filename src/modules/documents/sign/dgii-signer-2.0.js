// src/modules/documents/sign/dgii-signer-2.0.js
const { Signature } = require('dgii-ecf');
const { loadCompanyCertificate } = require('./certificate-loader');
const { AppError } = require('../../../shared/middlewares/error.middleware');

/**
 * Firma un XML usando dgii-ecf, aceptando rootTag para especificar el tipo de documento
 * @param {string} xmlString - XML sin firmar
 * @param {Company} company - Instancia de Company (con información del certificado)
 * @param {string} rootTag - Tipo de etiqueta raíz: 'SemillaModel' | 'ECF' | 'RFCE' | 'ACECF'
 * @returns {Promise<string>} XML firmado
 */
async function signXmlWithDgiiEcf(xmlString, company, rootTag) {
    if (!xmlString || typeof xmlString !== 'string') {
        throw new AppError('signXmlWithDgiiEcf: xmlString is required', 400, 'INVALID_XML');
    }

    // 1. Reutilizar tu lógica existente para descifrar el .p12 y extraer key/cert
    const { privateKeyPem, certificatePem } = await loadCompanyCertificate(company);

    // 2. Crear instancia de Signature con key y cert (ambos en formato PEM string)
    const signature = new Signature(privateKeyPem, certificatePem);

    // 3. Llamar al firmado de dgii-ecf
    try {
        const signedXml = signature.signXml(xmlString, rootTag);
        return signedXml;
    } catch (err) {
        throw new AppError(
            `dgii-ecf sign failed: ${err.message}`,
            500,
            'XML_SIGN_FAILED'
        );
    }
}

module.exports = { signXmlWithDgiiEcf };