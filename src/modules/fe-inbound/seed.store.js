// src/modules/fe-inbound/seed.store.js
const { QueryTypes } = require('sequelize');
const sequelize = require('../../config/database');
const InboundSeed = require('../../models/InboundSeed.model');

const TTL_MINUTES = process.env.NODE_ENV === 'development' ? 30 : 5;

async function createSeed(valor, { ip = null } = {}) {
    const expiresAt = new Date(Date.now() + TTL_MINUTES * 60 * 1000);
    await InboundSeed.create({
        valor,
        expiresAt,
        createdIp: ip
    });
    return expiresAt;
}

async function consumeSeedAtomic(valor, { ip = null, rnc = null, certFp = null } = {}) {
    const rows = await sequelize.query(
        `UPDATE inbound_seeds
            SET used_at      = NOW(),
                used_by_ip   = :ip,
                used_by_rnc  = :rnc,
                used_cert_fp = :certFp
          WHERE valor     = :valor
            AND used_at   IS NULL
            AND expires_at > NOW()
          RETURNING id, valor, expires_at`,
        {
            replacements: { valor, ip, rnc, certFp },
            type: QueryTypes.SELECT
        }
    );
    return rows[0] || null;
}

let cleanupTimer = null;
function startCleanup() {
    if (process.env.DISABLE_SEED_CLEANUP === 'true') return;
    cleanupTimer = setInterval(async () => {
        try {
            await sequelize.query(
                `DELETE FROM inbound_seeds
                  WHERE used_at IS NULL
                    AND expires_at < NOW() - INTERVAL '1 hour'`,
                { type: QueryTypes.DELETE }
            );

            // Después
            const logger = require('../../shared/logs/logger');
            // ...
        } catch (err) {
            logger.error('inbound_seeds cleanup failed', { err: err.message });
        }
    }, 5 * 60 * 1000);
    cleanupTimer.unref?.();
}

module.exports = {
    createSeed,
    consumeSeedAtomic,
    startCleanup,
    TTL_MINUTES
};