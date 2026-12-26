// src/modules/fe-inbound/ecf-parser.service.js
const { XMLParser } = require('fast-xml-parser');
const logger = require('../../shared/logs/logger');

const xmlParser = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    trimValues: true
});

/**
 * Extrae los campos de negocio del e-CF.
 * NO valida — solo extrae. Otro servicio valida.
 */
function parseEcfFields(rawXml) {
    let parsed;
    try {
        parsed = xmlParser.parse(rawXml);
    } catch (err) {
        const e = new Error('XML no parseable');
        e.code = 'ECF_PARSE_ERROR';
        throw e;
    }

    // DGII: root es <ECF> (o <ECF32>, etc.)
    const ecf = parsed?.ECF || parsed?.ECF32 || parsed?.ECF31 || parsed?.['ECF-31'];
    if (!ecf) {
        const e = new Error('XML no contiene raíz ECF');
        e.code = 'ECF_ROOT_MISSING';
        throw e;
    }

    const encabezado = ecf.Encabezado || {};
    const idDoc = encabezado.IdDoc || {};
    const emisor = encabezado.Emisor || {};
    const comprador = encabezado.Comprador || {};
    const totales = encabezado.Totales || {};

    return {
        encf: String(idDoc.eNCF || '').trim(),
        tipoeCF: String(idDoc.TipoeCF || '').trim(),
        fechaEmision: String(idDoc.FechaEmision || '').trim(),
        rncEmisor: String(emisor.RNCEmisor || '').trim(),
        razonSocialEmisor: String(emisor.RazonSocialEmisor || '').trim(),
        rncComprador: String(comprador.RNCComprador || '').trim(),
        razonSocialComprador: String(comprador.RazonSocialComprador || '').trim(),
        montoTotal: String(totales.MontoTotal || '').trim(),
        rawFields: { idDoc, emisor, comprador, totales }
    };
}

module.exports = { parseEcfFields };