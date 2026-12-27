const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const InvoiceAcecf = sequelize.define('InvoiceAcecf', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true
    },
    invoiceId: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        field: 'invoice_id'
    },
    rncEmisor: {
        type: DataTypes.STRING(15),
        allowNull: false,
        field: 'rnc_emisor',
        validate: {
            is: { args: /^\d{9}$|^\d{11}$/, msg: 'rncEmisor must be 9 or 11 digits' }
        }
    },
    rncComprador: {
        type: DataTypes.STRING(15),
        allowNull: false,
        field: 'rnc_comprador',
        validate: {
            is: { args: /^\d{9}$|^\d{11}$/, msg: 'rncComprador must be 9 or 11 digits' }
        }
    },
    encf: {
        type: DataTypes.STRING(20),
        allowNull: false,
        field: 'encf'
    },
    estado: {
        type: DataTypes.INTEGER,
        allowNull: false,
        validate: {
            isIn: { args: [[1, 2]], msg: 'estado must be 1 (Aprobado) or 2 (Rechazado)' }
        }
    },
    detalleRechazo: {
        type: DataTypes.STRING(250),
        allowNull: true,
        field: 'detalle_rechazo'
    },
    fechaHoraAprobacionComercial: {
        type: DataTypes.DATE,
        allowNull: false,
        field: 'fecha_hora_aprobacion_comercial'
    },
    montoTotal: {
        type: DataTypes.DECIMAL(18, 2),
        allowNull: true,
        field: 'monto_total',
        get() {
            const v = this.getDataValue('montoTotal');
            return v === null || v === undefined ? null : Number(v);
        }
    },
    xmlContent: {
        type: DataTypes.TEXT,
        allowNull: false,
        field: 'xml_content'
    },
    xmlSigned: {
        type: DataTypes.TEXT,
        allowNull: false,
        field: 'xml_signed'
    },
    certFp: {
        type: DataTypes.STRING(64),
        allowNull: true,
        field: 'cert_fp'
    },
    certSubject: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'cert_subject'
    }
}, {
    tableName: 'invoice_acecf',
    timestamps: true,
    underscored: true,
    indexes: [
        { unique: true, fields: ['invoice_id'], name: 'uq_invoice_acecf_invoice_id' },
    ],
    validate: {
        motivoRechazoRequerido() {
            if (Number(this.estado) === 2 && !String(this.detalleRechazo || '').trim()) {
                throw new Error('detalleRechazo is required when estado=2');
            }
        }
    }
});

module.exports = InvoiceAcecf;