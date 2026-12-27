// src/modules/fe-inbound/invoice-acecf.store.js
const { Invoice, InvoiceAcecf } = require('../../models');

/**
 * Busca la factura emitida por Expedinap cuyo NCF coincide con el eNCF
 * del ACECF recibido.
 */
async function findInvoiceByEncf(encf, rncEmisor) {
    return Invoice.findOne({ where: { ncf: encf, issuerRnc: rncEmisor } });
}

/**
 * Idempotencia: ¿ya existe un ACECF guardado para este eNCF?
 */
async function findAcecfByInvoice(invoiceId) {
    return InvoiceAcecf.findOne({ where: { invoiceId } });
}

/**
 * Persiste el ACECF recibido.
 * El XML ya viene firmado por Hadassa → xmlContent = xmlSigned.
 */
async function createAcecf({ invoiceId, fields, rawXml, fechaHoraAprobacion, certInfo }) {
    return InvoiceAcecf.create({
        invoiceId,
        rncEmisor: fields.rncEmisor,
        rncComprador: fields.rncComprador,
        encf: fields.encf,
        estado: Number(fields.estado),
        detalleRechazo: Number(fields.estado) === 2 ? fields.detalleMotivoRechazo : null,
        fechaHoraAprobacionComercial: fechaHoraAprobacion,
        montoTotal: fields.montoTotal ? Number(fields.montoTotal) : null,
        xmlContent: rawXml,
        xmlSigned: rawXml,           // ACECF ya viene firmado de Hadassa
        certFp: certInfo.fingerprint256,
        certSubject: certInfo.subject
    });
}

module.exports = { findInvoiceByEncf, findAcecfByInvoice, createAcecf };