const mongoose = require('mongoose');

const METODOS = ['efectivo', 'tarjeta', 'transferencia'];

// Un documento por sucursal y día con movimiento de dinero. Mientras "cerrado" es false solo cuenta cuántos movimientos
// hubo (cada pago lo toca, y por eso un pago y el cierre del mismo día nunca pasan "a la vez": uno espera al otro).
// Al cerrar el día se guardan los totales y ya no se modifica nada (RN-07).
const totalMetodoSchema = new mongoose.Schema({
  metodo: { type: String, enum: METODOS, required: true },
  pagosCentavos: { type: Number, required: true },
  numPagos: { type: Number, required: true },
  correccionesCentavos: { type: Number, required: true }, // ajustes que revierten pagos hechos con este método
  numCorrecciones: { type: Number, required: true },
  netoCentavos: { type: Number, required: true }
}, { _id: false });

const corteSchema = new mongoose.Schema({
  organizacionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organizacion', required: true, immutable: true },
  sucursalId: { type: mongoose.Schema.Types.ObjectId, ref: 'Sucursal', required: true, immutable: true },
  fecha: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/, immutable: true }, // día de la sucursal, AAAA-MM-DD
  cerrado: { type: Boolean, default: false },
  movimientos: { type: Number, default: 0 },
  zonaHoraria: String,
  porMetodo: [totalMetodoSchema],
  totalCentavos: Number,
  numPagos: Number,
  numCorrecciones: Number,
  notas: { type: String, maxlength: 500 },
  cerradoPor: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario' },
  cerradoEn: Date
}, {
  timestamps: true,
  toJSON: {
    virtuals: true,
    transform: (doc, ret) => {
      if (ret.porMetodo) {
        ret.porMetodo = ret.porMetodo.map((m) => ({
          metodo: m.metodo, pagos: m.pagosCentavos / 100, numPagos: m.numPagos,
          correcciones: m.correccionesCentavos / 100, numCorrecciones: m.numCorrecciones, neto: m.netoCentavos / 100
        }));
      }
      if (ret.totalCentavos !== undefined) ret.total = ret.totalCentavos / 100;
      delete ret.totalCentavos;
      delete ret.movimientos;
      delete ret.id;
      delete ret.__v;
      return ret;
    }
  }
});

corteSchema.virtual('folio').get(function () {
  return `CC-${String(this.fecha).replace(/-/g, '')}-${String(this._id).slice(-6).toUpperCase()}`;
});

corteSchema.index({ organizacionId: 1, sucursalId: 1, fecha: 1 }, { unique: true });
corteSchema.index({ organizacionId: 1, cerrado: 1, fecha: -1 });

const Corte = mongoose.model('Corte', corteSchema, 'cortes');
Corte.METODOS = METODOS;
module.exports = Corte;
