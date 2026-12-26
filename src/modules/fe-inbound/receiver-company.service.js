// src/modules/fe-inbound/receiver-company.service.js
const { Company } = require('../../models');

/**
 * Busca la empresa cuyo RNC coincide con el RNCComprador del e-CF.
 * Ajusta el campo ('rnc' o 'taxId') al nombre real en tu modelo Company.
 */
async function resolveReceiverCompany(rncComprador) {
    const company = await Company.findOne({
        where: { rnc: rncComprador }
    });
    if (!company) {
        const e = new Error(`No company with RNC ${rncComprador}`);
        e.code = 'COMPANY_NOT_FOUND';
        throw e;
    }
    return company;
}

module.exports = { resolveReceiverCompany };