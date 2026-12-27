// scripts/test-sign-arecf.js
require('dotenv').config();
const { signXmlWithDgiiEcf } = require('../src/modules/documents/sign/dgii-signer-2.0');
const { Company } = require('../src/models');

(async () => {
    const company = await Company.findOne({ where: { rnc: '02800918407' } });
    if (!company) { console.log('❌ Company not found'); process.exit(1); }

    const arecf = `<?xml version="1.0" encoding="utf-8"?>
<ARECF>
  <DetalleAcusedeRecibo>
    <Version>1.0</Version>
    <RNCEmisor>00199999996</RNCEmisor>
    <RNCComprador>02800918407</RNCComprador>
    <eNCF>E310000000001</eNCF>
    <Estado>0</Estado>
    <FechaHoraAcuseRecibo>27-12-2026 18:30:00</FechaHoraAcuseRecibo>
  </DetalleAcusedeRecibo>
</ARECF>`;

    try {
        const xmlSigned = await signXmlWithDgiiEcf(arecf, company, 'ARECF');
        console.log('✅ Signed OK, length:', xmlSigned.length);
        console.log('Has <Signature>:', /<Signature[\s>]/.test(xmlSigned));
        console.log(xmlSigned.substring(0, 300) + '...');
    } catch (err) {
        console.log('❌ Failed:', err.message);
    }
    process.exit(0);
})();