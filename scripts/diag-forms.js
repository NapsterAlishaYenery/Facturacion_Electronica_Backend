// scripts/diag-forms.js
const fs = require('fs');
const crypto = require('crypto');
const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const { SignedXml } = require('xml-crypto');

const path = process.argv[2];
const originalXml = fs.readFileSync(path, 'utf8');
const expected = 'veQhmXTyZnSioHMkwETncFYMUsmflwnNs5Q6+ZW4/OQ=';
const DS_NS = 'http://www.w3.org/2000/09/xmldsig#';

// Extraer cert del original
const doc0 = new DOMParser().parseFromString(originalXml, 'text/xml');
const certB64 = doc0.getElementsByTagNameNS(DS_NS, 'X509Certificate')[0]
    .textContent.replace(/\s+/g, '');
const certPem = '-----BEGIN CERTIFICATE-----\n' +
    certB64.match(/.{1,64}/g).join('\n') +
    '\n-----END CERTIFICATE-----\n';

function tryForm(label, xmlCandidate) {
    // Digest del remaining doc
    const doc = new DOMParser().parseFromString(xmlCandidate, 'text/xml');
    const sigs = doc.getElementsByTagNameNS(DS_NS, 'Signature');
    for (let i = sigs.length - 1; i >= 0; i--) sigs[i].parentNode.removeChild(sigs[i]);
    const remaining = new XMLSerializer().serializeToString(doc.documentElement);
    const hash = crypto.createHash('sha256').update(remaining, 'utf8').digest('base64');
    const digestMatch = hash === expected;

    // checkSignature
    const docForSig = new DOMParser().parseFromString(xmlCandidate, 'text/xml');
    const sigNode = docForSig.getElementsByTagNameNS(DS_NS, 'Signature')[0];
    const sig = new SignedXml({ publicCert: certPem });
    sig.loadSignature(sigNode);
    let checkResult;
    try {
        checkResult = sig.checkSignature(xmlCandidate);
    } catch (e) {
        checkResult = 'ERR: ' + e.message;
    }

    const mark = digestMatch || checkResult === true ? ' ✅' : '';
    console.log(`${label}${mark}`);
    console.log(`  digest match: ${digestMatch ? 'YES' : 'no'} (${hash.slice(0, 24)}...)`);
    console.log(`  checkSignature: ${checkResult}`);
}

const noBom = originalXml.charCodeAt(0) === 0xFEFF ? originalXml.slice(1) : originalXml;
const noCr = originalXml.replace(/\r/g, '');
const noBomNoCr = noBom.replace(/\r/g, '');
const compact = originalXml.replace(/>\s+</g, '><');
const compactNoBom = noBom.replace(/>\s+</g, '><');
const compactNoBomNoCr = noBomNoCr.replace(/>\s+</g, '><');

console.log('=== TRYING FORMS ===\n');
tryForm('as-is                    ', originalXml);
tryForm('no-BOM                   ', noBom);
tryForm('no-CR                    ', noCr);
tryForm('no-BOM + no-CR           ', noBomNoCr);
tryForm('compact (no ws between)  ', compact);
tryForm('compact + no-BOM         ', compactNoBom);
tryForm('compact + no-BOM + no-CR ', compactNoBomNoCr);