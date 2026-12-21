const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const InboundEcfDocument = sequelize.define('InboundEcfDocument', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true
    },
    companyId: {
        type: DataTypes.UUID,
        allowNull: false,
        field: 'company_id'
    },
    rncEmisor: {
        type: DataTypes.STRING(15),
        allowNull: false,
        field: 'rnc_emisor',
        validate: {
            notEmpty: { msg: 'rncEmisor is required' },
            is: {
                args: /^\d{9}$|^\d{11}$/,
                msg: 'rncEmisor must be 9 or 11 digits'
            }
        }
    },
    encf: {
        type: DataTypes.STRING(20),
        allowNull: false,
        field: 'encf',
        validate: {
            notEmpty: { msg: 'encf is required' },
            is: {
                args: /^[A-Za-z0-9]{9}$|^[A-Za-z0-9]{11}$|^[A-Za-z0-9]{13}$/,
                msg: 'encf must be 9, 11 or 13 alphanumeric chars'
            }
        }
    },
    tipoEcf: {
        type: DataTypes.STRING(2),
        allowNull: false,
        field: 'tipo_ecf',
        validate: {
            isIn: {
                args: [['31', '33', '34', '44', '45']],
                msg: 'tipoEcf must be one of: 31, 33, 34, 44, 45'
            }
        }
    },
    fechaEmision: {
        type: DataTypes.DATEONLY,
        allowNull: false,
        field: 'fecha_emision'
    },
    montoTotal: {
        type: DataTypes.DECIMAL(18, 2),
        allowNull: false,
        field: 'monto_total',
        // DECIMAL en pg devuelve string; coerciones a Number al leer
        get() {
            const v = this.getDataValue('montoTotal');
            return v === null || v === undefined ? null : Number(v);
        }
    },
    rncComprador: {
        type: DataTypes.STRING(15),
        allowNull: false,
        field: 'rnc_comprador',
        validate: {
            notEmpty: { msg: 'rncComprador is required' },
            is: {
                args: /^\d{9}$|^\d{11}$/,
                msg: 'rncComprador must be 9 or 11 digits'
            }
        }
    },
    xmlContent: {
        type: DataTypes.TEXT,
        allowNull: false,
        field: 'xml_content'
    },
    acecfXmlContent: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'acecf_xml_content'
    },
    acecfXmlSigned: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'acecf_xml_signed'
    },
    acecfEstado: {
        type: DataTypes.INTEGER,
        allowNull: true,
        field: 'acecf_estado',
        validate: {
            isValidEstado(value) {
                if (value === null || value === undefined) return;
                if (![1, 2].includes(Number(value))) {
                    throw new Error('acecfEstado must be 1 (Aceptado) or 2 (Rechazado)');
                }
            }
        }
    },
    acecfDetalleRechazo: {
        type: DataTypes.STRING(250),
        allowNull: true,
        field: 'acecf_detalle_rechazo',
        validate: {
            len: {
                args: [0, 250],
                msg: 'acecfDetalleRechazo cannot exceed 250 characters'
            }
        }
    },
    acecfFechaHora: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'acecf_fecha_hora'
    },
    status: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'pending',
        field: 'status',
        validate: {
            isIn: {
                args: [['pending', 'approved', 'rejected', 'sent', 'failed']],
                msg: 'status must be one of: pending, approved, rejected, sent, failed'
            }
        }
    },
    trackId: {
        type: DataTypes.STRING(50),
        allowNull: true,
        field: 'track_id'
    },
    dgiiResponse: {
        type: DataTypes.JSONB,
        allowNull: true,
        field: 'dgii_response'
    },
    sendAttempts: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
        field: 'send_attempts'
    }
}, {
    tableName: 'inbound_ecf_documents',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['company_id'], name: 'idx_inbound_ecf_company_id' },
        { fields: ['encf'], name: 'idx_inbound_ecf_encf' },
        { fields: ['status'], name: 'idx_inbound_ecf_status' },
        { fields: ['rnc_emisor'], name: 'idx_inbound_ecf_rnc_emisor' },
        { fields: ['rnc_comprador'], name: 'idx_inbound_ecf_rnc_comprador' },
        {
            unique: true,
            name: 'uq_inbound_ecf_document',
            fields: ['rnc_emisor', 'encf', 'rnc_comprador']
        }
    ],
    validate: {
        motivoRechazoRequerido() {
            if (Number(this.acecfEstado) === 2
                && (!this.acecfDetalleRechazo || !String(this.acecfDetalleRechazo).trim())) {
                throw new Error('acecfDetalleRechazo is required when acecfEstado=2 (Rechazado)');
            }
        }
    }
});

module.exports = InboundEcfDocument;