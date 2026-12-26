// scripts/diag-signature.js
const fs = require('fs');
const { DOMParser } = require('@xmldom/xmldom');
const { SignedXml } = require('xml-crypto');

// Lee el XML firmado EXACTO como lo emitió la herramienta
const xml = fs.readFileSync('./signed-seed.xml', 'utf8');

console.log('=== BYTES ===');
console.log('length:', xml.length);
console.log('first 40:', JSON.stringify(xml.slice(0, 40)));
console.log('last 40:', JSON.stringify(xml.slice(-40)));
console.log('has CR:', xml.includes('\r'));
console.log('trailing newline:', /\n$/.test(xml));

const DS_NS = 'http://www.w3.org/2000/09/xmldsig#';
const doc = new DOMParser().parseFromString(xml, 'text/xml');

const sigNodes = doc.getElementsByTagNameNS(DS_NS, 'Signature');
const certNodes = sigNodes[0].getElementsByTagNameNS(DS_NS, 'X509Certificate');
const certB64 = certNodes[0].textContent.replace(/\s+/g, '');
const certPem =
    '-----BEGIN CERTIFICATE-----\n' +
    certB64.match(/.{1,64}/g).join('\n') +
    '\n-----END CERTIFICATE-----\n';

const sig = new SignedXml({ publicCert: certPem });
sig.loadSignature(sigNodes[0]);

// Intento 1: string tal cual
const r1 = sig.checkSignature(xml);
console.log('checkSignature as-is:', r1);

// Intento 2: sin trailing newline
const r2 = sig.checkSignature(xml.replace(/\n$/, ''));
console.log('checkSignature no trailing NL:', r2);