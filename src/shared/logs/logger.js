// ============================================================
// Logger estructurado
// Wrapper sobre console con timestamps ISO y metadata JSON.
// Sin dependencias externas — se puede reemplazar por winston/pino
// en el futuro sin tocar el resto del código.
//
// Uso:
//   const logger = require('../../shared/logs/logger');
//   logger.info('Mensaje', { userId, action });
//   logger.error('Falló algo', { err: error.message });
// ============================================================

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

/**
 * Construye la línea de log.
 * En producción: JSON puro (para que lo coman Datadog/CloudWatch/etc).
 * En desarrollo:  texto legible con timestamp + nivel + mensaje + meta.
 */
function format(level, message, meta) {
    const timestamp = new Date().toISOString();

    if (IS_PRODUCTION) {
        const payload = { timestamp, level, message };
        if (meta && Object.keys(meta).length > 0) payload.meta = meta;
        return JSON.stringify(payload);
    }

    const metaStr = meta && Object.keys(meta).length > 0
        ? ' ' + JSON.stringify(meta)
        : '';
    return `[${timestamp}] ${level.toUpperCase().padEnd(5)} ${message}${metaStr}`;
}

const logger = {
    info(message, meta) {
        console.log(format('info', message, meta));
    },

    warn(message, meta) {
        console.warn(format('warn', message, meta));
    },

    error(message, meta) {
        console.error(format('error', message, meta));
    },

    debug(message, meta) {
        if (IS_PRODUCTION) return;
        console.log(format('debug', message, meta));
    }
};

module.exports = logger;