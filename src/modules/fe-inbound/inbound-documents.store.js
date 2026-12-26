// src/modules/fe-inbound/inbound-documents.store.js
const { InboundEcfDocument } = require('../../models');

/**
 * Busca por clave de negocio (3 campos que conforman el UNIQUE).
 */
async function findByKey(rncEmisor, encf, rncComprador) {
    return InboundEcfDocument.findOne({
        where: { rncEmisor, encf, rncComprador }
    });
}

/**
 * Persiste un e-CF entrante.
 * Solo escribe columnas de negocio — el detalle técnico
 * (certFp, certSubject, ip, userAgent) va en AuditLog.
 */
async function createDocument({ companyId, fields, rawXml }) {
    return InboundEcfDocument.create({
        companyId,
        rncEmisor:     fields.rncEmisor,
        rncComprador:  fields.rncComprador,
        encf:          fields.encf,
        tipoEcf:       fields.tipoeCF,                   // fields.tipoeCF (parser) → tipoEcf (modelo)
        fechaEmision:  fields.fechaEmision,              // DATEONLY acepta string YYYY-MM-DD
        montoTotal:    fields.montoTotal ? Number(fields.montoTotal) : null,
        xmlContent:    rawXml,                           // era xmlOriginal
        status:        'pending'                         // era estado: 'Recibido'
    });
}

module.exports = { findByKey, createDocument };