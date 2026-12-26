// scripts/diag-signature.js
const fs = require('fs');
const crypto = require('crypto');
const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const { SignedXml } = require('xml-crypto');

const path = process.argv[2] || './signed-seed.xml';
const xml = fs.readFileSync(path, 'utf8');
const DS_NS = 'http://www.w3.org/2000/09/xmldsig#';

console.log('=== FILE INFO ===');
console.log('path:       ', path);
console.log('bytes:      ', xml.length);
console.log('has BOM:    ', xml.charCodeAt(0) === 0xFEFF);
console.log('has CR:     ', xml.includes('\r'));
console.log('trailing NL:', /\n$/.test(xml));
console.log('xml-crypto: ', require('xml-crypto/package.json').version);

const doc = new DOMParser().parseFromString(xml, 'text/xml');
const sigNodes = doc.getElementsByTagNameNS(DS_NS, 'Signature');
const digestNodes = doc.getElementsByTagNameNS(DS_NS, 'DigestValue');
const expected = digestNodes[0].textContent.trim();

console.log('\n=== EXPECTED DIGEST ===');
console.log(expected);

// Clonar doc, quitar Signature (enveloped-signature transform manual)
const clone = new DOMParser().parseFromString(xml, 'text/xml');
const sigs = clone.getElementsByTagNameNS(DS_NS, 'Signature');
for (let i = sigs.length - 1; i >= 0; i--) sigs[i].parentNode.removeChild(sigs[i]);

const root = clone.documentElement;
const ser = new XMLSerializer().serializeToString(root);

console.log('\n=== REMAINING DOC (serialized, no c14n) ===');
console.log(JSON.stringify(ser));

const h1 = crypto.createHash('sha256').update(ser, 'utf8').digest('base64');
console.log('\nSHA256(serialized):', h1);
console.log('  matches?', h1 === expected ? '✅ YES' : '❌ no');

// xml-crypto checkSignature
const certNodes = sigNodes[0].getElementsByTagNameNS(DS_NS, 'X509Certificate');
const certB64 = certNodes[0].textContent.replace(/\s+/g, '');
const certPem = '-----BEGIN CERTIFICATE-----\n' +
    certB64.match(/.{1,64}/g).join('\n') +
    '\n-----END CERTIFICATE-----\n';

console.log('\n=== xml-crypto CHECK ===');

function tryCheck(label, candidateXml) {
    const sig = new SignedXml({ publicCert: certPem });
    sig.loadSignature(sigNodes[0]);
    try {
        console.log(`${label}:`, sig.checkSignature(candidateXml));
    } catch (e) {
        console.log(`${label}: ERROR ${e.message}`);
    }
}

tryCheck('as-is           ', xml);
tryCheck('no trailing NL  ', xml.replace(/\n$/, ''));
tryCheck('no CR           ', xml.replace(/\r/g, ''));
tryCheck('trimmed         ', xml.trim());