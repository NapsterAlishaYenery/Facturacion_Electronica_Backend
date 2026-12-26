// src/modules/fe-inbound/xmldsig.service.js
const crypto = require('crypto');
const { DOMParser } = require('@xmldom/xmldom');
const { SignedXml } = require('xml-crypto');

const DS_NS = 'http://www.w3.org/2000/09/xmldsig#';

/**
 * Intenta verificar la firma con una forma específica del XML.
 * Crea un SignedXml fresco cada vez para evitar estado compartido.
 */
function tryVerifyWithForm(xmlCandidate, certPem, sigNodeText) {
    try {
        // Re-parseamos el candidato para obtener el Signature Node correcto
        const candidateDoc = new DOMParser({
            errorHandler: { warning: () => { }, error: (m) => { throw new Error(m); } }
        }).parseFromString(xmlCandidate, 'text/xml');
        const candidateSig = candidateDoc.getElementsByTagNameNS(DS_NS, 'Signature')[0];
        if (!candidateSig) return false;

        const sig = new SignedXml({ publicCert: certPem });
        sig.loadSignature(candidateSig);
        return sig.checkSignature(xmlCandidate) === true;
    } catch {
        return false;
    }
}

/**
 * Verifica XMLDSig usando el X509Certificate EMBEBIDO en <KeyInfo>.
 * Prueba múltiples formas de canonicalización porque:
 *   - DGII/Viafirma firman compacto (sin ws entre tags)
 *   - Algunos firmantes firman pretty-printed (spec-compliant)
 */
function verifyXmlDSig(xmlString) {
    if (!xmlString || typeof xmlString !== 'string') {
        const e = new Error('XML vacío');
        e.code = 'EMPTY_XML';
        throw e;
    }

    let doc;
    try {
        doc = new DOMParser({
            errorHandler: {
                warning: () => { },
                error: (m) => { throw new Error(m); },
                fatalError: (m) => { throw new Error(m); }
            }
        }).parseFromString(xmlString, 'text/xml');
    } catch (err) {
        const e = new Error('XML malformado');
        e.code = 'MALFORMED_XML';
        throw e;
    }

    const sigNodes = doc.getElementsByTagNameNS(DS_NS, 'Signature');
    if (!sigNodes.length) {
        const e = new Error('XML sin <Signature>');
        e.code = 'NO_SIGNATURE';
        throw e;
    }
    const sigNode = sigNodes[0];

    const certNodes = sigNode.getElementsByTagNameNS(DS_NS, 'X509Certificate');
    if (!certNodes.length) {
        const e = new Error('Firma sin X509Certificate');
        e.code = 'NO_CERT';
        throw e;
    }

    const certB64 = certNodes[0].textContent.replace(/\s+/g, '');
    const certPem =
        '-----BEGIN CERTIFICATE-----\n' +
        certB64.match(/.{1,64}/g).join('\n') +
        '\n-----END CERTIFICATE-----\n';

    // Candidatos a probar (en orden de probabilidad)
    const candidates = [
        { name: 'original', xml: xmlString },
        { name: 'compact', xml: xmlString.replace(/>\s+</g, '><') },
        { name: 'no-bom', xml: xmlString.charCodeAt(0) === 0xFEFF ? xmlString.slice(1) : xmlString },
    ];
    // Dedupe: si no tiene BOM, no repetir
    if (candidates[2].xml === candidates[0].xml) candidates.pop();

    let valid = false;
    let matchedForm = null;
    for (const c of candidates) {
        if (tryVerifyWithForm(c.xml, certPem, sigNode.textContent)) {
            valid = true;
            matchedForm = c.name;
            break;
        }
    }

    if (!valid) {
        const e = new Error('Firma XMLDSig inválida');
        e.code = 'INVALID_SIGNATURE';
        throw e;
    }

    // Metadatos del cert
    const x509 = new crypto.X509Certificate(certPem);
    const certInfo = {
        pem: certPem,
        fingerprint256: x509.fingerprint256.replace(/:/g, ''),   // ← ✅ FIX: strip colons (64 chars)
        serialNumber: x509.serialNumber,
        subject: x509.subject,
        issuer: x509.issuer,
        validFrom: new Date(x509.validFrom),
        validTo: new Date(x509.validTo),
        matchedForm
    };

    return { valid: true, certInfo };
}

function checkCertValidity(certInfo) {
    const now = new Date();
    if (now < certInfo.validFrom) {
        const e = new Error('Certificado aún no vigente');
        e.code = 'CERT_NOT_YET_VALID';
        throw e;
    }
    if (now > certInfo.validTo) {
        const e = new Error('Certificado vencido');
        e.code = 'CERT_EXPIRED';
        throw e;
    }
}

/**
 * Extrae el RNC (9-11 dígitos) del subject del certificado.
 * Busca en: serialNumber > CN > O > UID > SAN (por orden de prioridad).
 */
function extractRncFromCertInfo(certInfo) {
    const subject = certInfo.subject || '';

    // 1. serialNumber (Viafirma: "serialNumber=IDCDO-02800918407")
    const serialMatch = subject.match(/serialNumber=[^\n]*?(\d{9,11})/i);
    if (serialMatch) return serialMatch[1];

    // 2. CN
    const cnMatch = subject.match(/CN=[^\n]*?(\d{9,11})/i);
    if (cnMatch) return cnMatch[1];

    // 3. Cualquier 9-11 dígitos en el subject
    const anyMatch = subject.match(/\b(\d{9,11})\b/);
    if (anyMatch) return anyMatch[1];

    return null;
}

module.exports = { verifyXmlDSig, checkCertValidity, extractRncFromCertInfo };