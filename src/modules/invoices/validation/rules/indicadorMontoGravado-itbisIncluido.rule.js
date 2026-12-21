// DT31 — Coherencia IndicadorMontoGravado ↔ itbisIncluido por línea.
// indicadorMontoGravado=0 → ITBIS NO incluido → itbisIncluido debe ser false (default)
// indicadorMontoGravado=1 → ITBIS incluido    → itbisIncluido debe ser true
// Solo aplica a items gravados con ITBIS > 0 (indicadorFacturacion 1 y 2).
// Items exentos (4) o 0% gravado (3) no se validan (no hay ITBIS que incluir/excluir).
// CREATE.
function indicadorMontoGravadoItbisIncluidoRule (value, helpers) {
    if (value.indicadorMontoGravado === undefined || value.indicadorMontoGravado === null) {
        return; // sin encabezado, nada que validar
    }

    const indicador = Number(value.indicadorMontoGravado);
    if (indicador !== 0 && indicador !== 1) return; // el schema ya validó 0/1

    // rate efectivo por indicadorFacturacion (replica itemsLineCoherenceRule)
    const expectedRates = { 0: 0, 1: 18, 2: 16, 3: 0, 4: 0 };

    for (let i = 0; i < value.items.length; i++) {
        const item = value.items[i];

        // Resolver indicadorFacturacion (mismo criterio que itemsLineCoherenceRule)
        let indFact = item.indicadorFacturacion;
        if (indFact === undefined) {
            if (item.itbisRate === 18) indFact = 1;
            else if (item.itbisRate === 16) indFact = 2;
            else if (item.itbisRate === 0) indFact = 4;
            else indFact = 4;
        }
        indFact = Number(indFact);

        const rate = expectedRates[indFact];
        // Solo items gravados con ITBIS > 0% (1=18%, 2=16%)
        if (rate === 0 || rate === undefined) continue;

        const itbisIncluido = item.itbisIncluido === true;

        if (indicador === 1 && !itbisIncluido) {
            return helpers.error('any.custom', {
                message: `Item ${i + 1}: indicadorMontoGravado=1 (ITBIS incluido en precio) requiere itbisIncluido=true en items gravados. ` +
                    `Item ${i + 1} tiene indicadorFacturacion=${indFact} (ITBIS ${rate}%) pero itbisIncluido=false. ` +
                    `Actívalo o cambia indicadorMontoGravado a 0.`
            });
        }
        if (indicador === 0 && itbisIncluido) {
            return helpers.error('any.custom', {
                message: `Item ${i + 1}: indicadorMontoGravado=0 (ITBIS NO incluido en precio) requiere itbisIncluido=false (default) en items gravados. ` +
                    `Item ${i + 1} tiene indicadorFacturacion=${indFact} (ITBIS ${rate}%) pero itbisIncluido=true. ` +
                    `Quítalo o cambia indicadorMontoGravado a 1.`
            });
        }
    }
}


// DT31 — update: solo valida si AMBOS (indicadorMontoGravado + items) están en el payload.
// Si solo viene uno, el service debe hacer la validación cruzada contra la factura existente.
function indicadorMontoGravadoItbisIncluidoUpdateRule(value, helpers) {
    if (value.indicadorMontoGravado === undefined || value.indicadorMontoGravado === null) return;
    if (!Array.isArray(value.items) || value.items.length === 0) return;

    const indicador = Number(value.indicadorMontoGravado);
    if (indicador !== 0 && indicador !== 1) return;

    const expectedRates = { 0: 0, 1: 18, 2: 16, 3: 0, 4: 0 };

    for (let i = 0; i < value.items.length; i++) {
        const item = value.items[i];

        // Si el update no trae indicadorFacturacion ni itbisRate del item, no podemos
        // resolver — el service hace la validación cruzada contra el registro en BD.
        let indFact = item.indicadorFacturacion;
        if (indFact === undefined && item.itbisRate === undefined) continue;
        if (indFact === undefined) {
            if (item.itbisRate === 18) indFact = 1;
            else if (item.itbisRate === 16) indFact = 2;
            else if (item.itbisRate === 0) indFact = 4;
            else indFact = 4;
        }
        indFact = Number(indFact);

        const rate = expectedRates[indFact];
        if (rate === 0 || rate === undefined) continue;

        const itbisIncluido = item.itbisIncluido === true;

        if (indicador === 1 && !itbisIncluido) {
            return helpers.error('any.custom', {
                message: `Item ${i + 1}: indicadorMontoGravado=1 requiere itbisIncluido=true en items gravados.`
            });
        }
        if (indicador === 0 && itbisIncluido) {
            return helpers.error('any.custom', {
                message: `Item ${i + 1}: indicadorMontoGravado=0 requiere itbisIncluido=false en items gravados.`
            });
        }
    }
}


// Regla: si hay ítems gravados con ITBIS (indicador 1 o 2), indicadorMontoGravado es obligatorio.
function indicadorMontoGravadoRequiredRule(value, helpers) {
    // 1. Si no hay items, no podemos validar (el schema ya exige al menos 1)
    if (!Array.isArray(value.items) || value.items.length === 0) return;

    // 2. Detectar si al menos un ítem está gravado con ITBIS > 0 (indicador 1 o 2)
    const expectedRates = { 0: 0, 1: 18, 2: 16, 3: 0, 4: 0 };
    let hayItemGravado = false;

    for (const item of value.items) {
        let indFact = item.indicadorFacturacion;
        if (indFact === undefined) {
            if (item.itbisRate === 18) indFact = 1;
            else if (item.itbisRate === 16) indFact = 2;
            else if (item.itbisRate === 0) indFact = 4;
            else indFact = 4;
        }
        indFact = Number(indFact);
        const rate = expectedRates[indFact];

        // Si encontramos al menos un ítem con ITBIS > 0, marcamos
        if (rate !== undefined && rate > 0) {
            hayItemGravado = true;
            break;
        }
    }

    // 3. Si hay ítems gravados y el campo no viene, error
    if (hayItemGravado && (value.indicadorMontoGravado === undefined || value.indicadorMontoGravado === null)) {
        return helpers.error('any.custom', {
            message: 'indicadorMontoGravado es obligatorio cuando la factura tiene al menos un ítem gravado con ITBIS (indicadorFacturacion 1 o 2). ' +
                     'Envía 0 si los precios NO incluyen ITBIS, o 1 si los precios YA incluyen ITBIS.'
        });
    }
}

module.exports = { indicadorMontoGravadoItbisIncluidoRule, indicadorMontoGravadoItbisIncluidoUpdateRule, indicadorMontoGravadoRequiredRule };