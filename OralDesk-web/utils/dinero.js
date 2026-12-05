const { HttpError } = require('../middlewares/errorHandler');

// El dinero se guarda en centavos (números enteros): así 0.1 + 0.2 no produce 0.30000000000000004
// y los saldos siempre cuadran al centavo.
const MAX_MONTO = 1000000; // por movimiento, en pesos

// Recibe pesos como número (no texto) con máximo 2 decimales y devuelve centavos enteros
function leerMonto(valor, nombre = 'El monto') {
  if (typeof valor !== 'number' || !Number.isFinite(valor)
      || Math.abs(valor * 100 - Math.round(valor * 100)) > 1e-6) {
    throw new HttpError(400, `${nombre} debe ser un número con máximo 2 decimales`);
  }
  const centavos = Math.round(valor * 100);
  if (centavos < 1 || centavos > MAX_MONTO * 100) {
    throw new HttpError(400, `${nombre} debe estar entre $0.01 y $${MAX_MONTO.toLocaleString('en-US')}`);
  }
  return centavos;
}

// Igual que leerMonto, pero admite 0 y negativos (totales de caja, que pueden ser cero)
function leerImporte(valor, nombre = 'El importe') {
  if (typeof valor !== 'number' || !Number.isFinite(valor)
      || Math.abs(valor * 100 - Math.round(valor * 100)) > 1e-6
      || Math.abs(valor) > MAX_MONTO * 1000) {
    throw new HttpError(400, `${nombre} debe ser un número con máximo 2 decimales`);
  }
  return Math.round(valor * 100);
}

const aPesos = (centavos) => centavos / 100;
const formatoPesos = (centavos) => '$' + aPesos(centavos).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

module.exports = { MAX_MONTO, leerMonto, leerImporte, aPesos, formatoPesos };
