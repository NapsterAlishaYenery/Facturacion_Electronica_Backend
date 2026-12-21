// ============================================================
// Generador de PDF desde Invoice
// Usa Puppeteer (Chromium headless) + Handlebars + qrcode.
// Soporta 3 formatos: a4 (default), ticket (80mm), half (media carta).
// ============================================================
//ARCHIVO TEMPORAR BORRAR CUANDO LOS PDG SEAN ACPETADOS 
const fs = require('fs').promises;
const path = require('path');
const Handlebars = require('handlebars');
const puppeteer = require('puppeteer');
const QRCode = require('qrcode');

const { UNITS } = require('../../../constants/dgii-units');
const { ADDITIONAL_TAXES } = require('../../../constants/dgii-tax-tables');
const { CURRENCIES } = require('../../../constants/dgii-currencies');
const { DGII_BASE_URLS } = require('../../../modules/dgii/dgii.constants');

// ------------------------------------------------------------
// Configuración de formatos
// ------------------------------------------------------------
const FORMATS = {
    a4: {
        template: 'invoice-template-a4.html',
        pdfOptions: {
            format: 'Letter',
            printBackground: true,
            margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' }
        }
    },
    ticket: {
        template: 'invoice-template-ticket.html',
        pdfOptions: {
            width: '80mm',
            printBackground: true,
            margin: { top: '0mm', right: '0mm', bottom: '0mm', left: '0mm' }
        }
    },
    half: {
        template: 'invoice-template-half.html',
        pdfOptions: {
            width: '216mm',
            height: '140mm',
            printBackground: true,
            margin: { top: '8mm', right: '10mm', bottom: '8mm', left: '10mm' }
        }
    }
};

const DEFAULT_FORMAT = 'a4';

// ------------------------------------------------------------
// Singleton del browser
// ------------------------------------------------------------
let browserInstance = null;

async function getBrowser() {
    if (!browserInstance || !browserInstance.connected) {
        browserInstance = await puppeteer.launch({
            headless: 'new',
            args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
        });
    }
    return browserInstance;
}

async function closeBrowser() {
    if (browserInstance) {
        await browserInstance.close();
        browserInstance = null;
    }
}

// ------------------------------------------------------------
// Helpers de Handlebars
// ------------------------------------------------------------
Handlebars.registerHelper('formatMoney', (value) => {
    const num = Number(value || 0).toFixed(2);
    return num.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
});

Handlebars.registerHelper('formatDate', (value) => {
    if (!value) return '';
    const d = new Date(value);
    if (isNaN(d.getTime())) return '';
    const day = String(d.getUTCDate()).padStart(2, '0');
    const month = String(d.getUTCMonth() + 1).padStart(2, '0');
    const year = d.getUTCFullYear();
    return `${day}/${month}/${year}`;
});

Handlebars.registerHelper('formatDateDDMMYYYY', (value) => {
    if (!value) return '';
    const d = new Date(value);
    if (isNaN(d.getTime())) return '';
    const day = String(d.getUTCDate()).padStart(2, '0');
    const month = String(d.getUTCMonth() + 1).padStart(2, '0');
    const year = d.getUTCFullYear();
    return `${day}-${month}-${year}`;
});

Handlebars.registerHelper('eq', (a, b) => a === b);

// ------------------------------------------------------------
// Cache de templates
// ------------------------------------------------------------
const templateCache = {};

async function getTemplate(format) {
    if (templateCache[format]) return templateCache[format];
    const config = FORMATS[format];
    if (!config) throw new Error(`Unsupported PDF format: ${format}`);
    const templatePath = path.join(__dirname, config.template);
    const html = await fs.readFile(templatePath, 'utf8');
    templateCache[format] = Handlebars.compile(html);
    return templateCache[format];
}

function isValidFormat(format) {
    return Object.prototype.hasOwnProperty.call(FORMATS, format);
}

function normalizeFormat(format) {
    const f = String(format || DEFAULT_FORMAT).toLowerCase();
    return isValidFormat(f) ? f : DEFAULT_FORMAT;
}

// ------------------------------------------------------------
// Mapeos DGII
// ------------------------------------------------------------
const TYPE_NAMES = {
    '31': 'Factura de Crédito Fiscal Electrónica',
    '32': 'Factura de Consumo Electrónica',
    '33': 'Nota de Débito Electrónica',
    '34': 'Nota de Crédito Electrónica',
    '41': 'Compras Electrónico',
    '43': 'Gastos Menores Electrónico',
    '44': 'Regímenes Especiales Electrónica',
    '45': 'Gubernamental Electrónico',
    '46': 'Comprobante para Exportaciones Electrónico',
    '47': 'Comprobante para Pagos al Exterior Electrónico'
};

const CODIGO_MODIFICACION_LABELS = {
    1: 'Anula el NCF modificado',
    2: 'Corrige Texto del Comprobante Fiscal modificado',
    3: 'Corrige montos del NCF modificado',
    4: 'Reemplazo NCF emitido en contingencia',
    5: 'Referencia Factura Consumo Electrónica'
};

const STATUS_NAMES = {
    'draft': 'Borrador',
    'signed': 'Firmada',
    'sent': 'Enviada a DGII',
    'accepted': 'Aceptada por DGII',
    'rejected': 'Rechazada por DGII',
    'contingency': 'Contingencia'
};

// ------------------------------------------------------------
// Helpers internos
// ------------------------------------------------------------
function fmtDate(date) {
    if (!date) return '';
    const d = new Date(date);
    if (isNaN(d.getTime())) return '';
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = d.getUTCFullYear();
    return `${dd}-${mm}-${yyyy}`;
}

function fmtDateTime(date) {
    if (!date) return '';
    const d = new Date(date);
    if (isNaN(d.getTime())) return '';
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = d.getUTCFullYear();
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mi = String(d.getUTCMinutes()).padStart(2, '0');
    const ss = String(d.getUTCSeconds()).padStart(2, '0');
    return `${dd}-${mm}-${yyyy} ${hh}:${mi}:${ss}`;
}

// ⭐ NUEVO: normaliza cualquier formato a dd-MM-yyyy
function normalizeDateDMY(value) {
    if (!value) return '';
    if (value instanceof Date) {
        return isNaN(value.getTime()) ? '' : fmtDate(value);
    }
    const s = String(value).trim();
    // dd-MM-yyyy o dd/MM/yyyy
    let m = s.match(/^(\d{2})[-\/](\d{2})[-\/](\d{4})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    // yyyy-MM-dd o yyyy/MM/dd (con o sin T al final)
    m = s.match(/^(\d{4})[-\/](\d{2})[-\/](\d{2})/);
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
    return '';
}

// ⭐ NUEVO: normaliza cualquier formato a dd-MM-yyyy HH:mm:ss
function normalizeDateTimeDMY(value) {
    if (!value) return '';
    if (value instanceof Date) {
        return isNaN(value.getTime()) ? '' : fmtDateTime(value);
    }
    const s = String(value).trim();

    // ISO 8601: yyyy-MM-ddTHH:mm:ss o yyyy-MM-dd HH:mm:ss
    let m = s.match(/^(\d{4})[-\/](\d{2})[-\/](\d{2})[T\s](\d{1,2}):(\d{2}):(\d{2})/);
    if (m) {
        const hh = String(m[4]).padStart(2, '0');
        return `${m[3]}-${m[2]}-${m[1]} ${hh}:${m[5]}:${m[6]}`;
    }
    // dd-MM-yyyy HH:mm:ss
    m = s.match(/^(\d{2})[-\/](\d{2})[-\/](\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})/);
    if (m) {
        const hh = String(m[4]).padStart(2, '0');
        return `${m[1]}-${m[2]}-${m[3]} ${hh}:${m[5]}:${m[6]}`;
    }
    return '';
}

// ⭐ DGII §18.2.3: URL usa ddMMyyyy (sin guiones)
function toDgiiDate(value) {
    const dmy = normalizeDateDMY(value);
    return dmy ? dmy.replace(/-/g, '') : '';
}

// ⭐ DGII §18.2.3: URL usa ddMMyyyy HH:mm:ss (colones crudos, solo espacio → %20)
function toDgiiDateTime(value) {
    const dmy = normalizeDateTimeDMY(value);
    if (!dmy) return '';
    const [fecha, hora] = dmy.split(' ');
    return `${fecha.replace(/-/g, '')} ${hora}`;
}

function extractXmlTag(xml, tagName) {
    if (!xml || typeof xml !== 'string') return '';
    const match = xml.match(new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`));
    return match ? match[1].trim() : '';
}

function extractSecurityCode(xmlSigned) {
    if (!xmlSigned || typeof xmlSigned !== 'string') return '';
    const match = xmlSigned.match(/<SignatureValue[^>]*>([\s\S]+?)<\/SignatureValue>/);
    if (!match) return '';
    const clean = match[1].replace(/\s+/g, '');
    return clean.substring(0, 6);
}

function resolveTimbreBaseUrl(company, isFC) {
    const env = String(company?.dgiiEnvironment || process.env.DGII_ENV || 'testecf');
    const base = DGII_BASE_URLS[env];

    if (isFC) {
        return base?.timbreFc || 'https://fc.dgii.gov.do/certecf/ConsultaTimbreFC';
    }
    return base?.timbre || 'https://ecf.dgii.gov.do/certecf/ConsultaTimbre';
}

// ------------------------------------------------------------
// URL del QR — MISMA ESTRUCTURA, solo fix de fechas DGII
// ------------------------------------------------------------
function buildQRCodeData(invoice, company = null) {
    const xml = invoice?.xmlSigned || '';
    if (!xml) return null;

    const securityCode = extractSecurityCode(xml);
    if (!securityCode) return null;

    const tipoECF = String(extractXmlTag(xml, 'TipoeCF') || invoice.type || '');
    const issuerRnc = extractXmlTag(xml, 'RNCEmisor') || invoice.issuerRnc || '';
    const receiverRnc = extractXmlTag(xml, 'RNCComprador') || invoice.receiverRnc || '';
    const ncf = extractXmlTag(xml, 'eNCF') || invoice.ncf || '';
    const fechaEmision = extractXmlTag(xml, 'FechaEmision') || fmtDate(invoice.issuedAt);
    const fechaFirma = extractXmlTag(xml, 'FechaHoraFirma') || '';
    const montoRaw = extractXmlTag(xml, 'MontoTotal') || invoice.total;

    const totalNumber = Number(montoRaw);
    if (!issuerRnc || !ncf || !Number.isFinite(totalNumber)) return null;

    const formattedTotal = totalNumber.toFixed(2);
    const isFC = tipoECF === '32' && totalNumber < 250000;
    const baseUrl = resolveTimbreBaseUrl(company, isFC);

    // === FC < 250K: URL corta (sin cambios) ===
    if (isFC) {
        const params = [
            `RncEmisor=${encodeURIComponent(issuerRnc)}`,
            `ENCF=${encodeURIComponent(ncf)}`,
            `MontoTotal=${encodeURIComponent(formattedTotal)}`,
            `CodigoSeguridad=${encodeURIComponent(securityCode)}`
        ].join('&');
        return `${baseUrl}?${params}`;
    }

    if (!fechaEmision || !fechaFirma) return null;

    // ⭐ FIX: tomar la fecha tal cual viene del XML y solo quitarle los guiones.
    // - FechaEmision: "20-11-2026" → "20112026" (o "2026-11-20" → "20261120", como antes)
    // - FechaFirma:   "20-11-2026 03:36:28" → "20112026 03:36:28"
    //                 luego el espacio se convierte a %20 y los ":" quedan crudos
    const fechaEmisionUrl = String(fechaEmision).replace(/-/g, '');
    const fechaFirmaUrl = String(fechaFirma).replace(/-/g, '').replace(/ /g, '%20');

    const params = [
        `RncEmisor=${encodeURIComponent(issuerRnc)}`,
        `RncComprador=${encodeURIComponent(receiverRnc)}`,
        `ENCF=${encodeURIComponent(ncf)}`,
        `FechaEmision=${fechaEmisionUrl}`,
        `MontoTotal=${encodeURIComponent(formattedTotal)}`,
        `FechaFirma=${fechaFirmaUrl}`,
        `CodigoSeguridad=${encodeURIComponent(securityCode)}`
    ].join('&');

    return `${baseUrl}?${params}`;
}

// ------------------------------------------------------------
// ⭐ NUEVO: extracción de ISC por línea (opcional)
// Solo retorna valores si la línea trae impuestosAdicionales
// ------------------------------------------------------------
function extractLineISC(lineJson) {
    const result = { iscEspecifico: 0, iscAdvalorem: 0, cdt: 0, propina: 0, otros: 0 };

    const arr = lineJson.impuestosAdicionales
        || lineJson.taxItems
        || lineJson.additionalTaxes
        || [];

    if (Array.isArray(arr)) {
        arr.forEach(t => {
            const code = String(t.tipoImpuesto || t.code || '').padStart(3, '0');
            const monto = Number(t.montoImpuesto || t.monto || 0);
            const tax = ADDITIONAL_TAXES[code];
            if (!tax || !monto) return;

            if (tax.category === 'isc_especifico') result.iscEspecifico += monto;
            else if (tax.category === 'isc_advalorem') result.iscAdvalorem += monto;
            else if (code === '002') result.cdt += monto;
            else if (code === '001') result.propina += monto;
            else result.otros += monto;
        });
    }

    // Fallback a campos directos
    if (Number(lineJson.iscEspecifico) > 0) result.iscEspecifico = Number(lineJson.iscEspecifico);
    if (Number(lineJson.iscAdvalorem) > 0) result.iscAdvalorem = Number(lineJson.iscAdvalorem);

    return result;
}

// ------------------------------------------------------------
// Construye el payload para el template
// ------------------------------------------------------------
async function buildTemplateData(invoice, lines, company, sequence = null) {
    const type = String(invoice.type);
    const isNota = type === '33' || type === '34';
    const isExportacion = type === '46';
    const isPagoExterior = type === '47';

    // ⭐ NUEVO: comprador opcional (excepto tipo 43)
    const hasBuyerData = !!(
        invoice.receiverName ||
        invoice.receiverRnc ||
        invoice.receiverIdentificadorExtranjero
    );
    const hasBuyer = type !== '43' && hasBuyerData;

    // === QR + Seguridad ===
    let qrDataUrl = null;
    let qrUrl = null;
    let securityCode = '';
    const fechaHoraFirmaRaw = invoice.xmlSigned
        ? extractXmlTag(invoice.xmlSigned, 'FechaHoraFirma') || null
        : null;

    if (invoice.xmlSigned) {
        securityCode = extractSecurityCode(invoice.xmlSigned);
        qrUrl = buildQRCodeData(invoice, company);

        console.log("URL QR: " + qrUrl);

        if (qrUrl) {
            qrDataUrl = await QRCode.toDataURL(qrUrl, {
                width: 200,
                margin: 1,
                color: { dark: '#000000', light: '#ffffff' }
            });
        }
    }

    // === PASO 1: formatear líneas base (sin flags showX) ===
    const baseLines = lines.map(l => {
        const line = typeof l.toJSON === 'function' ? l.toJSON() : l;
        const itemName = line.itemName || line.description || 'Item';
        const description = line.description || null;
        const hasDescription = description && description !== itemName;
        const indicador = Number(line.indicadorFacturacion);
        const unidadCodigo = line.unidadMedida ? Number(line.unidadMedida) : null;
        const recargo = Number(line.recargo || 0);
        const descuentoLinea = Number(line.discount || 0);

        // ⭐ ISC opcional (retorna 0 si no existe)
        const isc = extractLineISC(line);

        return {
            lineNumber: line.lineNumber,
            itemCode: line.itemCode || null,
            itemName,
            description: hasDescription ? description : null,
            hasDescription,
            indicadorFacturacion: indicador,
            showExentoMarker: indicador === 4,
            quantity: Number(line.quantity).toFixed(2),
            unidadMedida: unidadCodigo,
            unidadMedidaLabel: unidadCodigo ? (UNITS[unidadCodigo]?.name || `Código ${unidadCodigo}`) : null,
            unitPrice: Number(line.unitPrice).toFixed(2),
            discount: descuentoLinea.toFixed(2),
            hasDiscount: descuentoLinea > 0,
            recargo: recargo.toFixed(2),
            hasRecargo: recargo > 0,
            itbisRate: Number(line.itbisRate),
            itbisAmount: Number(line.itbisAmount).toFixed(2),
            total: Number(line.total).toFixed(2),
            gradosAlcohol: line.gradosAlcohol ? Number(line.gradosAlcohol).toFixed(2) : null,
            precioUnitarioReferencia: line.precioUnitarioReferencia
                ? Number(line.precioUnitarioReferencia).toFixed(2)
                : null,
            // ISC por línea
            iscEspecifico: isc.iscEspecifico.toFixed(2),
            iscAdvalorem: isc.iscAdvalorem.toFixed(2),
            hasIscEspecifico: isc.iscEspecifico > 0,
            hasIscAdvalorem: isc.iscAdvalorem > 0,
            _rawIscEspecifico: isc.iscEspecifico,
            _rawIscAdvalorem: isc.iscAdvalorem,
            _rawCdt: isc.cdt,
            _rawPropina: isc.propina,
            _rawOtros: isc.otros
        };
    });

    // === PASO 2: columnas globales (MISMO flag para <thead> y <td>) ===
    const colFlags = {
        showUnidad: baseLines.some(l => !!l.unidadMedidaLabel),
        showGradosAlcohol: baseLines.some(l => !!l.gradosAlcohol),
        showPVP: baseLines.some(l => !!l.precioUnitarioReferencia),
        showISC: baseLines.some(l => l.hasIscEspecifico || l.hasIscAdvalorem),
        showDiscount: baseLines.some(l => l.hasDiscount),
        showRecargo: baseLines.some(l => l.hasRecargo)
    };

    // === PASO 3: inyectar flag a cada línea (garantiza alineación) ===
    const formattedLines = baseLines.map(l => ({
        ...l,
        showUnidad: colFlags.showUnidad,
        showGradosAlcohol: colFlags.showGradosAlcohol,
        showPVP: colFlags.showPVP,
        showISC: colFlags.showISC,
        showDiscount: colFlags.showDiscount,
        showRecargo: colFlags.showRecargo
    }));

    // === Totales de ISC / CDT / Propina ===
    let totalIscEspecifico = 0;
    let totalIscAdvalorem = 0;
    let totalCdt = 0;
    let totalPropina = 0;
    let totalOtros = 0;
    baseLines.forEach(l => {
        totalIscEspecifico += l._rawIscEspecifico;
        totalIscAdvalorem += l._rawIscAdvalorem;
        totalCdt += l._rawCdt;
        totalPropina += l._rawPropina;
        totalOtros += l._rawOtros;
    });
    const totalIsc = totalIscEspecifico + totalIscAdvalorem;

    // === Suma de recargos ===
    const totalRecargos = lines.reduce((sum, l) => {
        const line = typeof l.toJSON === 'function' ? l.toJSON() : l;
        return sum + Number(line.recargo || 0);
    }, 0);

    // === Logo ===
    const invoiceLogo = Array.isArray(company.logos) && company.logos.length > 0
        ? company.logos[0]
        : null;

    const municipioLabel = company.municipality?.name || null;
    const provinciaLabel = company.province?.name || null;

    // === Fecha vencimiento ===
    const fechaVencimientoSecuencia = sequence?.expiresAt || null;
    // ⭐ NUEVO: excluir E32 (spec DGII no lo muestra)
    const showFechaVencimiento = type !== '32' && !!fechaVencimientoSecuencia;

    // === Descuentos / Recargos globales ===
    const descuentosORecargos = (invoice.descuentosORecargos || []).map(d => {
        const dc = typeof d.toJSON === 'function' ? d.toJSON() : d;
        return {
            numeroLinea: Number(dc.numeroLinea),
            tipoAjuste: dc.tipoAjuste,
            descripcion: dc.descripcion || null,
            tipoValor: dc.tipoValor,
            valor: dc.valor ? Number(dc.valor).toFixed(2) : null,
            monto: Number(dc.monto || 0).toFixed(2),
            indicadorFacturacion: Number(dc.indicadorFacturacion)
        };
    });

    const hasDescuentos = descuentosORecargos.length > 0;

    return {
        // === Identificación ===
        type,
        typeName: TYPE_NAMES[type] || `e-CF ${type}`,
        ncf: invoice.ncf,
        status: invoice.status,
        statusName: STATUS_NAMES[invoice.status] || invoice.status,
        fechaVencimientoSecuencia,
        fechaVencimientoSecuenciaLabel: fechaVencimientoSecuencia
            ? normalizeDateDMY(fechaVencimientoSecuencia)
            : null,
        showFechaVencimiento,
        totalPaginas: invoice.totalPaginas || 1,

        // === Emisor ===
        issuerRnc: company.rnc,
        issuerName: company.name,
        issuerTradeName: company.tradeName,
        issuerSucursal: company.sucursal,
        issuerAddress: company.address,
        issuerMunicipioLabel: municipioLabel,
        issuerProvinciaLabel: provinciaLabel,
        issuerPhone: company.phone,
        issuerEmail: company.email,
        issuerEconomicActivity: company.economicActivity,
        logoUrl: invoiceLogo?.secureUrl || null,

        // === Comprador ===
        hasBuyer,
        receiverRnc: invoice.receiverRnc,
        receiverName: invoice.receiverName,
        receiverIdentificadorExtranjero: invoice.receiverIdentificadorExtranjero,
        receiverPais: invoice.receiverPais,

        // === Fechas (display) ===
        issuedAt: invoice.issuedAt,
        issuedAtLabel: normalizeDateDMY(invoice.issuedAt),
        fechaHoraFirmaRaw,
        fechaHoraFirmaLabel: normalizeDateTimeDMY(fechaHoraFirmaRaw),

        // === Referencia (notas 33/34) ===
        isNota,
        isExportacion,
        isPagoExterior,
        modifiedNcf: invoice.modifiedNcf,
        modifiedNcfDate: invoice.modifiedNcfDate,
        modifiedNcfDateLabel: normalizeDateDMY(invoice.modifiedNcfDate),
        modificationCode: invoice.modificationCode,
        modificationCodeLabel: invoice.modificationCode
            ? (CODIGO_MODIFICACION_LABELS[Number(invoice.modificationCode)] || `Código ${invoice.modificationCode}`)
            : null,
        modificationReason: invoice.modificationReason,

        // === Transporte (46) ===
        transporte: {
            via: invoice.transporteVia,
            paisOrigen: invoice.transportePaisOrigen,
            paisDestino: invoice.transportePaisDestino,
            direccionDestino: invoice.transporteDireccionDestino,
            compania: invoice.transporteNombreCompania,
            conductor: invoice.transporteConductor,
            placa: invoice.transportePlaca
        },

        // === Info adicional (46) ===
        infoAdicional: {
            fechaEmbarque: invoice.infoFechaEmbarque,
            numeroEmbarque: invoice.infoNumeroEmbarque,
            numeroContenedor: invoice.infoNumeroContenedor,
            puertoEmbarque: invoice.infoNombrePuertoEmbarque,
            condicionesEntrega: invoice.infoCondicionesEntrega,
            totalFob: invoice.infoTotalFob,
            seguro: invoice.infoSeguro,
            flete: invoice.infoFlete,
            totalCif: invoice.infoTotalCif,
            regimenAduanero: invoice.infoRegimenAduanero
        },

        // === Líneas + flags ===
        lines: formattedLines,
        colFlags,

        // === Totales base ===
        subtotal: Number(invoice.subtotal || 0).toFixed(2),
        montoGravadoTotal: Number(invoice.montoGravado || 0).toFixed(2),
        exemptAmount: invoice.exemptAmount ? Number(invoice.exemptAmount).toFixed(2) : null,
        itbis: Number(invoice.itbis || 0).toFixed(2),
        montoImpuestoAdicional: invoice.montoImpuestoAdicional
            ? Number(invoice.montoImpuestoAdicional).toFixed(2)
            : null,
        total: Number(invoice.total || 0).toFixed(2),
        totalItbisRetenido: invoice.totalItbisRetenido
            ? Number(invoice.totalItbisRetenido).toFixed(2)
            : null,
        totalIsrRetencion: invoice.totalIsrRetencion
            ? Number(invoice.totalIsrRetencion).toFixed(2)
            : null,
        totalRecargos: totalRecargos > 0 ? totalRecargos.toFixed(2) : null,
        hasTotalRecargos: totalRecargos > 0,

        // === ISC / CDT / Propina ===
        hasIsc: totalIsc > 0,
        totalIsc: totalIsc.toFixed(2),
        totalIscEspecifico: totalIscEspecifico.toFixed(2),
        totalIscAdvalorem: totalIscAdvalorem.toFixed(2),
        hasCdt: totalCdt > 0,
        totalCdt: totalCdt.toFixed(2),
        hasPropina: totalPropina > 0,
        totalPropina: totalPropina.toFixed(2),
        hasOtrosImpuestos: totalOtros > 0,
        totalOtrosImpuestos: totalOtros.toFixed(2),

        // === Descuentos / Recargos globales ===
        descuentosORecargos,
        hasDescuentos,

        // === QR ===
        qrDataUrl,
        qrUrl,
        securityCode,
        hasQR: !!qrDataUrl,

        generatedAt: new Date()
    };
}

// ------------------------------------------------------------
// Generar PDF
// ------------------------------------------------------------
async function generateInvoicePDF(invoice, lines, company, format = DEFAULT_FORMAT, sequence = null) {
    if (!invoice || !lines || !company) {
        throw new Error('generateInvoicePDF: invoice, lines y company son requeridos');
    }

    const normalizedFormat = normalizeFormat(format);
    const config = FORMATS[normalizedFormat];

    const data = await buildTemplateData(invoice, lines, company, sequence);

    const template = await getTemplate(normalizedFormat);
    const html = template(data);

    const browser = await getBrowser();
    const page = await browser.newPage();

    try {
        await page.setContent(html, { waitUntil: 'networkidle0' });
        const pdfBuffer = await page.pdf(config.pdfOptions);
        return Buffer.isBuffer(pdfBuffer) ? pdfBuffer : Buffer.from(pdfBuffer);
    } finally {
        await page.close();
    }
}

module.exports = {
    generateInvoicePDF,
    closeBrowser,
    buildTemplateData,
    isValidFormat,
    normalizeFormat,
    FORMATS,
    buildQRCodeData,
    extractSecurityCode,
    // Para tests
    toDgiiDate,
    toDgiiDateTime,
    normalizeDateDMY,
    normalizeDateTimeDMY
};