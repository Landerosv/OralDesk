const mongoose = require('mongoose');

// La cuenta de un paciente guarda solo su saldo pendiente. El detalle de cada cargo, pago y ajuste
// está en MovimientoCuenta; el saldo se actualiza en la misma transacción que el movimiento.
const cuentaSchema = new mongoose.Schema({
  organizacionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organizacion', required: [true, 'La organización es obligatoria'], immutable: true },
  pacienteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Paciente', required: [true, 'El paciente es obligatorio'], immutable: true },
  // En centavos. Nunca es negativo: no se cobra más de lo que se debe.
  saldoCentavos: {
    type: Number,
    default: 0,
    min: [0, 'El saldo no puede ser negativo'],
    validate: { validator: Number.isInteger, message: 'El saldo debe estar en centavos enteros' }
  }
}, {
  timestamps: true,
  toJSON: {
    transform: (doc, ret) => {
      ret.saldo = ret.saldoCentavos / 100;
      delete ret.saldoCentavos;
      delete ret.__v;
      return ret;
    }
  }
});

// Una cuenta por paciente y clínica
cuentaSchema.index({ organizacionId: 1, pacienteId: 1 }, { unique: true });
// Para la lista de saldos pendientes, de mayor a menor
cuentaSchema.index({ organizacionId: 1, saldoCentavos: -1 });

module.exports = mongoose.model('Cuenta', cuentaSchema, 'cuentas');
