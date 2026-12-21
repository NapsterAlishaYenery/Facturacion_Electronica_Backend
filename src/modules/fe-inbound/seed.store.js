const TTL_MS = 5 * 60 * 1000; // 5 minutos
const seeds = new Map(); // seedId -> { expiresAt }

function createSeed(seedId) {
    const expiresAt = Date.now() + TTL_MS;
    seeds.set(seedId, { expiresAt });
    return new Date(expiresAt);
}

function consumeSeed(seedId) {
    const entry = seeds.get(seedId);
    if (!entry) return false;
    seeds.delete(seedId);
    return entry.expiresAt > Date.now();
}

// Limpieza periódica ligera
setInterval(() => {
    const now = Date.now();
    for (const [key, val] of seeds.entries()) {
        if (val.expiresAt <= now) seeds.delete(key);
    }
}, 60 * 1000).unref();

module.exports = { createSeed, consumeSeed };
