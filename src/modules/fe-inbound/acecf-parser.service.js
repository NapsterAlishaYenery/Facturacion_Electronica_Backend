// src/modules/fe-inbound/acecf-parser.service.js
const { XMLParser } = require('fast-xml-parser');

const xmlParser = new XMLParser({
    ignoreAttributes: false,
    parseTagValue: false,
    trimValues: true
});

/**
 * Extrae los campos de negocio del ACECF.
 * NO valida — solo extrae. El validator hace las validaciones.
 *
 * Estructura del ACECF (XSD DGII):
 *   <ACECF>
 *     <DetalleAprobacionComercial>
 *       <Version>1.0</Version>
 *       <RNCEmisor>...</RNCEmisor>              ← Expedinap (emisor original)
 *       <eNCF>...</eNCF>                         ← eNCF original
 *       <FechaEmision>DD-MM-YYYY</FechaEmision>
 *       <MontoTotal>...</MontoTotal>
 *       <RNCComprador>...</RNCComprador>         ← Hadassa (quien aprueba)
 *       <Estado>1|2</Estado>                     ← 1=Aprobado, 2=Rechazado
 *       <DetalleMotivoRechazo>...</DetalleMotivoRechazo>  (solo si Estado=2)
 *       <FechaHoraAprobacionComercial>DD-MM-YYYY HH:MM:SS</FechaHoraAprobacionComercial>
 *     </DetalleAprobacionComercial>
 *     <Signature ...>...</Signature>
 *   </ACECF>
 */
function parseAcecfFields(rawXml) {
    let parsed;
    try {
        parsed = xmlParser.parse(rawXml);
    } catch (err) {
        const e = new Error('XML no parseable');
        e.code = 'ACECF_PARSE_ERROR';
        throw e;
    }

    const acecf = parsed?.ACECF;
    if (!acecf) {
        const e = new Error('XML no contiene raíz ACECF');
        e.code = 'ACECF_ROOT_MISSING';
        throw e;
    }

    const detalle = acecf.DetalleAprobacionComercial || {};

    return {
        encf: String(detalle.eNCF || '').trim(),
        rncEmisor: String(detalle.RNCEmisor || '').trim(),
        rncComprador: String(detalle.RNCComprador || '').trim(),
        estado: Number(detalle.Estado || 0),
        detalleMotivoRechazo: String(detalle.DetalleMotivoRechazo || '').trim(),
        fechaEmision: String(detalle.FechaEmision || '').trim(),
        montoTotal: String(detalle.MontoTotal || '').trim(),
        fechaHoraAprobacionComercial: String(detalle.FechaHoraAprobacionComercial || '').trim(),
        rawFields: { detalle }
    };
}

/**
 * Valida campos requeridos del ACECF.
 * El cert↔RNC se valida en el service (reusando validateCertMatchesEmisor).
 */
function validateRequiredAcecfFields(fields) {
    const missing = [];
    for (const f of ['encf', 'rncEmisor', 'rncComprador', 'fechaHoraAprobacionComercial']) {
        if (!fields[f]) missing.push(f);
    }
    if (missing.length) {
        const e = new Error(`Campos requeridos ausentes: ${missing.join(', ')}`);
        e.code = 'ACECF_MISSING_FIELDS';
        e.missing = missing;
        throw e;
    }

    const estadoNum = Number(fields.estado);
    if (![1, 2].includes(estadoNum)) {
        const e = new Error(
            `estado debe ser 1 (Aprobado) o 2 (Rechazado), recibido: ${fields.estado}`
        );
        e.code = 'ACECF_INVALID_ESTADO';
        throw e;
    }

    if (estadoNum === 2 && !String(fields.detalleMotivoRechazo || '').trim()) {
        const e = new Error('detalleMotivoRechazo es requerido cuando estado=2');
        e.code = 'ACECF_MISSING_REJECT_REASON';
        throw e;
    }

    return true;
}

module.exports = { parseAcecfFields, validateRequiredAcecfFields };