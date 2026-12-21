// ============================================================
// Constantes del módulo Approvals (ACECF)
// ============================================================

// Estado del ACECF según XSD oficial DGII (EstadoType)
const ACECF_ESTADO = Object.freeze({
    ACEPTADO: 1,
    RECHAZADO: 2
});

// Solo estos tipos de e-CF son aprobables vía ACECF
const APPROVABLE_TYPES = Object.freeze(['31', '33', '34', '44', '45']);

// Máquina de estados del flujo local
//   pending  → recepción, pendiente de decisión del usuario
//   approved → ACECF generado + firmado + enviado OK (Estado=1)
//   rejected → ACECF generado + firmado + enviado OK (Estado=2)
//   sent     → reservado para flujo asíncrono (cola); no usado en MVP
//   failed   → decisión tomada pero el envío a DGII falló (reintentable)
const INBOUND_STATUS = Object.freeze({
    PENDING: 'pending',
    APPROVED: 'approved',
    REJECTED: 'rejected',
    SENT: 'sent',
    FAILED: 'failed'
});

// Estados desde los cuales se puede (re)intentar enviar el ACECF
const RETRYABLE_STATUSES = Object.freeze([
    INBOUND_STATUS.PENDING,
    INBOUND_STATUS.FAILED
]);

// Versión del ACECF exigida por el XSD
const ACECF_VERSION = '1.0';

module.exports = {
    ACECF_ESTADO,
    APPROVABLE_TYPES,
    INBOUND_STATUS,
    RETRYABLE_STATUSES,
    ACECF_VERSION
};