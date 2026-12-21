// Valida que el monto total de los items sea coherente con el CodigoModificacion.
// El usuario es responsable de mandar los items con los montos correctos:
//   code 2 (Corrige Texto)  → total DEBE ser 0 (items con precio 0)
//   code 3 (Corrige Montos) → total DEBE ser > 0 (el monto del ajuste)
//   code 1 (Anulación)      → se valida en service contra el original (requiere DB)
//   code 4, 5               → no se valida monto aquí
function notaModificacionMontoRule(value, helpers) {
    if (value.type !== '33' && value.type !== '34') return;
    if (value.modificationCode === undefined || value.modificationCode === null) return;
    if (!Array.isArray(value.items) || value.items.length === 0) return;

    const code = Number(value.modificationCode);

    // Calcular monto total de los items tal como vienen
    const total = value.items.reduce((sum, it) => {
        const qty = Number(it.quantity || 0);
        const price = Number(it.unitPrice || 0);
        const discount = Number(it.discount || 0);
        const recargo = Number(it.recargo || 0);
        const rate = Number(it.itbisRate ?? 18);
        const base = (qty * price) - discount + recargo;
        const itbis = base * (rate / 100);
        return sum + base + itbis;
    }, 0);

    if (code === 2 && Math.abs(total) > 0.01) {
        return helpers.error('any.custom', {
            message: `Tipo ${value.type} con CodigoModificacion=2 (Corrige Texto) requiere que los items tengan monto total = 0. ` +
                `El monto calculado actual es ${total.toFixed(2)}. ` +
                `Envía los items con precioUnitario=0 y itbisRate=0 (sin ITBIS). ` +
                `Si el ajuste SÍ es monetario, usa CodigoModificacion=3 (Corrige Montos).`
        });
    }

    if (code === 3 && total <= 0.01) {
        return helpers.error('any.custom', {
            message: `Tipo ${value.type} con CodigoModificacion=3 (Corrige Montos) requiere que los items tengan monto total > 0. ` +
                `Envía los items con el monto del ajuste. ` +
                `Si es solo corrección de texto sin monto, usa CodigoModificacion=2.`
        });
    }
}

function notaModificacionMontoUpdateRule(value, helpers) {
    // En update, solo valida si items viene en el payload
    if (!Array.isArray(value.items) || value.items.length === 0) return;
    return notaModificacionMontoRule(value, helpers);
}

module.exports = { notaModificacionMontoRule, notaModificacionMontoUpdateRule };