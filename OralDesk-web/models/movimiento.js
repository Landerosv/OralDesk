const mongoose = require('mongoose');

const TIPOS = ['entrada', 'salida', 'traspaso', 'ajuste'];
// Motivos válidos para cada tipo de movimiento
const MOTIVOS = {
  entrada: ['compra', 'donacion', 'devolucion', 'inventario_inicial'],
  salida: ['uso_consulta', 'caducado', 'danado', 'perdida', 'otro'],
  traspaso: ['traspaso'],
  ajuste: ['conteo_fisico']
};
const entero = { validator: Number.isInteger, message: 'Debe ser un número entero' };

// Historial (kárdex) de todo lo que entra y sale del inventario.
// Un movimiento nunca se edita ni se borra: si hubo un error, se corrige con otro movimiento o con un ajuste.
const movimientoSchema = new mongoose.Schema({
  organizacionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Organizacion',
    required: [true, 'La organización es obligatoria'],
    immutable: true
  },
  tipo: {
    type: String,
    required: [true, 'El tipo de movimiento es obligatorio'],
    enum: { values: TIPOS, message: 'El tipo "{VALUE}" no es válido' }
  },
  motivo: {
    type: String,
    required: [true, 'El motivo es obligatorio']
  },
  productoId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Producto',
    required: [true, 'El producto es obligatorio']
  },
  // Sucursal donde ocurre el movimiento (en un traspaso, la de origen)
  sucursalId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Sucursal',
    required: [true, 'La sucursal es obligatoria']
  },
  // Solo en traspasos
  sucursalDestinoId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Sucursal'
  },
  cantidad: {
    type: Number,
    required: [true, 'La cantidad es obligatoria'],
    min: [1, 'La cantidad debe ser al menos 1'],
    validate: entero
  },
  // Foto de la existencia antes y después, para poder reconstruir el historial
  existenciaAntes: { type: Number, required: true },
  existenciaDespues: { type: Number, required: true },
  destinoAntes: { type: Number },
  destinoDespues: { type: Number },
  // Costo unitario en las entradas (para calcular el valor del inventario)
  costoUnitario: {
    type: Number,
    min: [0, 'El costo no puede ser negativo']
  },
  // Cita en la que se usó el material (salidas por uso en consulta)
  citaId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Cita'
  },
  usuarioId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Usuario',
    required: [true, 'El usuario es obligatorio']
  },
  nota: {
    type: String,
    trim: true,
    maxlength: [300, 'La nota no puede pasar de 300 caracteres']
  }
}, { timestamps: true }); // createdAt es la fecha y hora del movimiento

// Reglas que dependen del tipo de movimiento
movimientoSchema.pre('validate', function () {
  const permitidos = MOTIVOS[this.tipo];
  if (permitidos && this.motivo && !permitidos.includes(this.motivo)) {
    this.invalidate('motivo', `El motivo "${this.motivo}" no corresponde a un movimiento de tipo ${this.tipo}`);
  }
  if (this.tipo === 'traspaso') {
    if (!this.sucursalDestinoId) {
      this.invalidate('sucursalDestinoId', 'El traspaso necesita una sucursal de destino');
    } else if (String(this.sucursalDestinoId) === String(this.sucursalId)) {
      this.invalidate('sucursalDestinoId', 'La sucursal de destino debe ser distinta a la de origen');
    }
  } else if (this.sucursalDestinoId) {
    this.invalidate('sucursalDestinoId', 'Solo los traspasos llevan sucursal de destino');
  }
  if (this.citaId && !(this.tipo === 'salida' && this.motivo === 'uso_consulta')) {
    this.invalidate('citaId', 'Solo las salidas por uso en consulta se ligan a una cita');
  }
});

// Historial de un producto, de una sucursal (como origen o destino) y por tipo, del más reciente al más antiguo
movimientoSchema.index({ organizacionId: 1, productoId: 1, createdAt: -1 });
movimientoSchema.index({ organizacionId: 1, sucursalId: 1, createdAt: -1 });
movimientoSchema.index({ organizacionId: 1, sucursalDestinoId: 1, createdAt: -1 });
movimientoSchema.index({ organizacionId: 1, tipo: 1, createdAt: -1 });

movimientoSchema.statics.TIPOS = TIPOS;
movimientoSchema.statics.MOTIVOS = MOTIVOS;

module.exports = mongoose.model('Movimiento', movimientoSchema, 'movimientos');
