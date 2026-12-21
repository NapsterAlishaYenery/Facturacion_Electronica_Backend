const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const DgiiToken = sequelize.define('DgiiToken', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true
    },
    companyId: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        field: 'company_id'
    },
    token: {
        type: DataTypes.TEXT,
        allowNull: false,
        validate: { notEmpty: { msg: 'token is required' } }
    },
    issuedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        field: 'issued_at'
    },
    expiresAt: {
        type: DataTypes.DATE,
        allowNull: false,
        field: 'expires_at'
    },
    rawResponse: {
        type: DataTypes.JSONB,
        allowNull: true,
        field: 'raw_response'
    }
}, {
    tableName: 'dgii_tokens',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['company_id'], unique: true, name: 'idx_dgii_tokens_company_id' },
        { fields: ['expires_at'], name: 'idx_dgii_tokens_expires_at' }
    ]
});

module.exports = DgiiToken;