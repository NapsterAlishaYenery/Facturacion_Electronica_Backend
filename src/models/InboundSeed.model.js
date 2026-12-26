// src/models/InboundSeed.model.js
const { DataTypes } = require('sequelize');
const sequelize = require('../config/database'); // ajusta al path real de tu instancia

const InboundSeed = sequelize.define('InboundSeed', {
    id: {
        type: DataTypes.BIGINT,
        primaryKey: true,
        autoIncrement: true
    },
    valor: {
        type: DataTypes.STRING(128),
        allowNull: false,
        unique: true
    },
    expiresAt: {
        type: DataTypes.DATE,
        allowNull: false,
        field: 'expires_at'
    },
    usedAt: {
        type: DataTypes.DATE,
        allowNull: true,
        field: 'used_at'
    },
    usedByIp: {
        type: DataTypes.INET,
        allowNull: true,
        field: 'used_by_ip'
    },
    usedByRnc: {
        type: DataTypes.STRING(20),
        allowNull: true,
        field: 'used_by_rnc'
    },
    usedCertFp: {
        type: DataTypes.STRING(64),
        allowNull: true,
        field: 'used_cert_fp'
    },
    createdIp: {
        type: DataTypes.INET,
        allowNull: true,
        field: 'created_ip'
    }
}, {
    tableName: 'inbound_seeds',
    underscored: true,
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
    indexes: [
        { unique: true, fields: ['valor'] },
        { fields: ['expires_at'] }
    ]
});

module.exports = InboundSeed;