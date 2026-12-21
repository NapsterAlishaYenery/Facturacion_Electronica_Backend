// ============================================================
// invoice-lines.builder.js
// Calcula los totales de una línea de factura y propaga los
// campos DGII del payload.
// ============================================================

const { InvoiceLine } = require('../../../../models');

// ------------------------------------------------------------
// Helper: calcular totales de una línea de factura
// ------------------------------------------------------------
function calculateLineTotals(item) {
    const quantity = Number(item.quantity);
    const unitPrice = Number(item.unitPrice);
    const discount = Number(item.discount || 0);
    const recargo = Number(item.recargo || 0);

    // Resolver indicadorFacturacion (si viene explícito, se respeta;
    // si no, se infiere de itbisRate con backward-compat).
    let indicador = item.indicadorFacturacion;
    if (indicador === undefined || indicador === null) {
        const rate = Number(item.itbisRate ?? 18);
        if (rate === 18) indicador = 1;
        else if (rate === 16) indicador = 2;
        else if (rate === 0) indicador = 4; // default: exento
        else indicador = 4;
    }
    indicador = Number(indicador);

    // Tasa efectiva según indicador
    const itbisRate = InvoiceLine.getRateFromIndicador(indicador);

    // Base = (cantidad × precio) - descuento + recargo
    // const lineBase = (quantity * unitPrice) - discount + recargo;

    // ITBIS = base × (tasa / 100)
    // const itbisAmount = lineBase * (itbisRate / 100);

    // Total de la línea = base + ITBIS
    // const total = Math.round((lineBase + itbisAmount) * 100) / 100;

    // ============================================================
    // Cálculo de la base e ITBIS de la línea
    //
    // Modo A (itbisIncluido = false, default):
    //   unitPrice es NETO.
    //   base  = (qty × unitPrice) - discount + recargo
    //   itbis = base × (tasa / 100)
    //   total = base + itbis
    //
    // Modo B (itbisIncluido = true):
    //   unitPrice YA trae ITBIS.
    //   gross = (qty × unitPrice) - discount + recargo   ← con ITBIS
    //   base  = gross / (1 + tasa/100)
    //   itbis = gross - base
    //   total = gross
    //
    // Exento (indicador 4) o tasa 0 (indicador 3):
    //   NO se divide: base = gross, itbis = 0, total = gross.
    // ============================================================
    const gross = (quantity * unitPrice) - discount + recargo;
    const esExento = indicador === 4;
    const tasaCero = itbisRate === 0;
    const sinItbis = esExento || tasaCero;
    const itbisIncluido = Boolean(item.itbisIncluido);

    let lineBase;
    let itbisAmount;
    let total;

    if (itbisIncluido && !sinItbis) {
        // Modo B: el gross ya trae ITBIS → desglosar
        const factor = 1 + (itbisRate / 100);
        lineBase = gross / factor;
        itbisAmount = gross - lineBase;
        total = gross;
    } else {
        // Modo A (o exento/tasa 0): el gross es la base
        lineBase = gross;
        itbisAmount = sinItbis ? 0 : lineBase * (itbisRate / 100);
        total = lineBase + itbisAmount;
    }

    // ============================================================
    // DT30 — <OtraMonedaDetalle> del <Item>
    //
    // Regla: el cliente manda `precioOtraMoneda` y el service calcula
    // `montoItemOtraMoneda = precioOtraMoneda × quantity
    //                       - descuentoOtraMoneda
    //                       + recargoOtraMoneda`.
    //
    // Si el cliente manda `montoItemOtraMoneda` explícito, se respeta.
    // Si NO manda `precioOtraMoneda`, todos quedan null (no se emite
    // el bloque para esa línea).
    // ============================================================
    const precioOtraMoneda = item.precioOtraMoneda != null
        ? Number(item.precioOtraMoneda)
        : null;
    const descuentoOtraMoneda = item.descuentoOtraMoneda != null
        ? Number(item.descuentoOtraMoneda)
        : null;
    const recargoOtraMoneda = item.recargoOtraMoneda != null
        ? Number(item.recargoOtraMoneda)
        : null;

    let montoItemOtraMoneda = item.montoItemOtraMoneda != null
        ? Number(item.montoItemOtraMoneda)
        : null;

    if (precioOtraMoneda !== null && montoItemOtraMoneda === null) {
        const montoCalculado =
            (precioOtraMoneda * quantity)
            - (descuentoOtraMoneda || 0)
            + (recargoOtraMoneda || 0);
        montoItemOtraMoneda = Math.round((montoCalculado + Number.EPSILON) * 100) / 100;
    }

    return {
        // Calculados
        quantity,
        unitPrice,
        discount,
        recargo,
        itbisRate,
        indicadorFacturacion: indicador,
        itbisIncluido,
        // lineBase: Math.round(lineBase * 100) / 100,
        // itbisAmount: Math.round(itbisAmount * 100) / 100,
        lineBase: lineBase,           // Sin redondear aquí
        itbisAmount: itbisAmount,     // Sin redondear aquí
        total,

        // Propagados tal cual desde el payload (nuevos campos DGII)
        itemName: item.itemName ?? null,
        description: item.description ?? null,
        indicadorBienoServicio: item.indicadorBienoServicio ?? 1,
        unidadMedida: item.unidadMedida ?? null,
        cantidadReferencia: item.cantidadReferencia ?? null,
        unidadReferencia: item.unidadReferencia ?? null,
        gradosAlcohol: item.gradosAlcohol ?? null,
        precioUnitarioReferencia: item.precioUnitarioReferencia ?? null,
        fechaElaboracion: item.fechaElaboracion ?? null,
        fechaVencimientoItem: item.fechaVencimientoItem ?? null,
        // DT31 — Sub-bloques del <Item>
        additionalCodes: item.additionalCodes ?? null,
        subcantidades: item.subcantidades ?? null,
        subDescuentos: item.subDescuentos ?? null,
        subRecargos: item.subRecargos ?? null,
        impuestosAdicionales: item.impuestosAdicionales ?? null,
        pesoNetoKilogramo: item.pesoNetoKilogramo ?? null,
        pesoNetoMineria: item.pesoNetoMineria ?? null,
        tipoAfiliacion: item.tipoAfiliacion ?? null,
        liquidacion: item.liquidacion ?? null,
        // DT32 — Subtotal informativo: a qué grupo pertenece esta línea
        subtotalId: item.subtotalId ?? null,
        // DT30 — <OtraMonedaDetalle> (4 campos del ítem)
        precioOtraMoneda,
        descuentoOtraMoneda,
        recargoOtraMoneda,
        montoItemOtraMoneda,
    };
}

module.exports = { calculateLineTotals };