// src/modules/fe-inbound/fe-inbound.limiter.js
const rateLimit = require('express-rate-limit');

const feSeedLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'development',
    message: {
        success: false,
        error: {
            code: 'FE_SEED_RATE_LIMIT',
            message: 'Too many seed requests. Please try again later.'
        }
    }
});

const feInboundLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'development',
    message: {
        success: false,
        error: {
            code: 'FE_INBOUND_RATE_LIMIT',
            message: 'Too many inbound e-CF requests. Please try again later.'
        }
    }
});

module.exports = { feSeedLimiter, feInboundLimiter };