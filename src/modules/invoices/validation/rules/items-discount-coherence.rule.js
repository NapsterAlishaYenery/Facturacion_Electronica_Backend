// items-discount-coherence.rule.js (VERSIÓN REFORZADA)
function itemsDiscountCoherenceRule(value, helpers) {
    for (let i = 0; i < value.items.length; i++) {
        const item = value.items[i];
        const hasDiscount = item.discount !== undefined && Number(item.discount) > 0;
        const hasRecargo  = item.recargo !== undefined && Number(item.recargo) > 0;
        const hasSubDesc  = Array.isArray(item.subDescuentos) && item.subDescuentos.length > 0;
        const hasSubRec   = Array.isArray(item.subRecargos)  && item.subRecargos.length  > 0;

        // --- DESCUENTOS ---
        if (hasDiscount && !hasSubDesc) {
            return helpers.error('any.custom', {
                message: `Item ${i + 1}: discount > 0 requiere subDescuentos[] (DGII: <DescuentoMonto> debe ser la suma de <MontoSubDescuento>). ` +
                    `Envía subDescuentos: [{ tipoSubDescuento: "$", montoSubDescuento: ${item.discount} }]`
            });
        }
        if (hasSubDesc && !hasDiscount) {
            return helpers.error('any.custom', {
                message: `Item ${i + 1}: subDescuentos[] requiere discount > 0 (necesario para calcular el total de la línea).`
            });
        }

        // --- RECARGOS ---
        if (hasRecargo && !hasSubRec) {
            return helpers.error('any.custom', {
                message: `Item ${i + 1}: recargo > 0 requiere subRecargos[] (DGII: <RecargoMonto> debe ser la suma de <MontoSubRecargo>). ` +
                    `Envía subRecargos: [{ tipoSubRecargo: "$", montoSubRecargo: ${item.recargo} }]`
            });
        }
        if (hasSubRec && !hasRecargo) {
            return helpers.error('any.custom', {
                message: `Item ${i + 1}: subRecargos[] requiere recargo > 0 (necesario para calcular el total de la línea).`
            });
        }

        // --- Coherencia de montos (si ambos vienen) ---
        if (hasSubDesc) {
            let sum = 0;
            for (let j = 0; j < item.subDescuentos.length; j++) {
                const sd = item.subDescuentos[j];
                if (sd.tipoSubDescuento === '%') {
                    if (sd.subDescuentoPorcentaje == null) {
                        return helpers.error('any.custom', {
                            message: `Item ${i + 1}, subDescuentos[${j}]: tipoSubDescuento='%' requiere subDescuentoPorcentaje.`
                        });
                    }
                    sum += (item.quantity * item.unitPrice) * (Number(sd.subDescuentoPorcentaje) / 100);
                } else {
                    sum += Number(sd.montoSubDescuento || 0);
                }
            }
            if (Math.abs(sum - Number(item.discount)) > 0.01) {
                return helpers.error('any.custom', {
                    message: `Item ${i + 1}: discount (${item.discount}) no coincide con la suma de subDescuentos (${sum.toFixed(2)}).`
                });
            }
        }

        if (hasSubRec) {
            let sum = 0;
            for (let j = 0; j < item.subRecargos.length; j++) {
                const sr = item.subRecargos[j];
                if (sr.tipoSubRecargo === '%') {
                    if (sr.subRecargoPorcentaje == null) {
                        return helpers.error('any.custom', {
                            message: `Item ${i + 1}, subRecargos[${j}]: tipoSubRecargo='%' requiere subRecargoPorcentaje.`
                        });
                    }
                    sum += (item.quantity * item.unitPrice) * (Number(sr.subRecargoPorcentaje) / 100);
                } else {
                    sum += Number(sr.montoSubRecargo || 0);
                }
            }
            if (Math.abs(sum - Number(item.recargo)) > 0.01) {
                return helpers.error('any.custom', {
                    message: `Item ${i + 1}: recargo (${item.recargo}) no coincide con la suma de subRecargos (${sum.toFixed(2)}).`
                });
            }
        }
    }
}

function itemsDiscountCoherenceUpdateRule(value, helpers) {
    if (!Array.isArray(value.items)) return;
    return itemsDiscountCoherenceRule(value, helpers);
}

module.exports = { itemsDiscountCoherenceRule, itemsDiscountCoherenceUpdateRule };