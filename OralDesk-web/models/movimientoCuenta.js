const mongoose = require('mongoose');

const TIPOS = ['cargo', 'pago', 'ajuste'];
const METODOS = ['efectivo', 'tarjeta', 'transferencia'];
const SENTIDOS = ['aumenta', 'disminuye'];
const LETRA = { cargo: 'C', pago: 'P', ajuste: 'A' };

const limpiar = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v);

// Libro de la cuenta de cada paciente. Los movimientos no se editan ni se borran (RN-07):
// un error se corrige con otro movimiento de tipo "ajuste", que queda ligado al original.
//   cargo  = lo que el paciente debe (sube el saldo)
//   pago   = lo que paga, completo o en abonos (baja el saldo)
//   ajuste = corrección, con sentido "aumenta" o "disminuye" y un motivo
const movimientoSchema = new mongoose.Schema({
  organizacionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organizacion', required: [true, 'La organización es obligatoria'], immutable: true },
  pacienteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Paciente', required: [true, 'El paciente es obligatorio'], immutable: true },
  sucursalId: { type: mongoose.Schema.Types.ObjectId, ref: 'Sucursal', required: [true, 'La sucursal es obligatoria'], immutable: true },
  tipo: { type: String, enum: { values: TIPOS, message: 'El tipo "{VALUE}" no es válido' }, required: true, immutable: true },
  // Siempre positivo y en centavos; el tipo (y el sentido, en los ajustes) dice si suma o resta
  montoCentavos: {
    type: Number,
    required: [true, 'El monto es obligatorio'],
    min: [1, 'El monto debe ser de al menos un centavo'],
    validate: { validator: Number.isInteger, message: 'El monto debe estar en centavos enteros' },
    immutable: true
  },
  metodo: {
    type: String,
    enum: { values: METODOS, message: 'El método de pago "{VALUE}" no es válido' },
    required: [function () { return this.tipo === 'pago'; }, 'El método de pago es obligatorio'],
    immutable: true
  },
  sentido: {
    type: String,
    enum: { values: SENTIDOS, message: 'El sentido "{VALUE}" no es válido' },
    required: [function () { return this.tipo === 'ajuste'; }, 'El sentido del ajuste es obligatorio'],
    immutable: true
  },
  // Cargo y pago: concepto. Ajuste: el motivo de la corrección.
  concepto: {
    type: String,
    required: [true, 'El concepto es obligatorio'],
    trim: true,
    set: limpiar,
    maxlength: [200, 'El concepto no puede pasar de 200 caracteres'],
    match: [/\p{L}/u, 'El concepto debe contener al menos una letra'],
    immutable: true
  },
  consultaId: { type: mongoose.Schema.Types.ObjectId, ref: 'Consulta', immutable: true }, // cargo ligado a una consulta
  referenciaId: { type: mongoose.Schema.Types.ObjectId, ref: 'MovimientoCuenta', immutable: true }, // ajuste ligado al movimiento que corrige
  saldoDespuesCentavos: { type: Number, required: true, immutable: true }, // cómo quedó el saldo con este movimiento
  registradoPor: { type: mongoose.Schema.Types.ObjectId, ref: 'Usuario', required: true, immutable: true },
  fecha: { type: Date, default: Date.now, immutable: true }
}, {
  timestamps: true,
  toJSON: {
    virtuals: true,
    transform: (doc, ret) => {
      ret.monto = ret.montoCentavos / 100;
      ret.saldoDespues = ret.saldoDespuesCentavos / 100;
      delete ret.montoCentavos;
      delete ret.saldoDespuesCentavos;
      delete ret.id;
      delete ret.__v;
      return ret;
    }
  }
});

// Número del comprobante: tipo, fecha y los últimos 6 caracteres del id (único sin llevar un contador)
movimientoSchema.virtual('folio').get(function () {
  const dia = this.fecha ? this.fecha.toISOString().slice(0, 10).replace(/-/g, '') : '00000000';
  return `${LETRA[this.tipo] || 'M'}-${dia}-${String(this._id).slice(-6).toUpperCase()}`;
});

// Historial de un paciente, del más reciente al más antiguo
movimientoSchema.index({ organizacionId: 1, pacienteId: 1, fecha: -1, _id: -1 });
// Para los cortes de caja y reportes por sucursal
movimientoSchema.index({ organizacionId: 1, sucursalId: 1, fecha: -1 });

const MovimientoCuenta = mongoose.model('MovimientoCuenta', movimientoSchema, 'movimientoscuenta');
MovimientoCuenta.TIPOS = TIPOS;
MovimientoCuenta.METODOS = METODOS;
MovimientoCuenta.SENTIDOS = SENTIDOS;
module.exports = MovimientoCuenta;
