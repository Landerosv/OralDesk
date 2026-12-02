const mongoose = require('mongoose');

const entero = { validator: Number.isInteger, message: 'Debe ser un número entero' };

// Cuánto hay de un producto en una sucursal. Hay un documento por cada par producto–sucursal.
// La cantidad solo cambia a través de un Movimiento (entrada, salida, traspaso o ajuste).
const existenciaSchema = new mongoose.Schema({
  organizacionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Organizacion',
    required: [true, 'La organización es obligatoria'],
    immutable: true
  },
  productoId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Producto',
    required: [true, 'El producto es obligatorio'],
    immutable: true
  },
  sucursalId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Sucursal',
    required: [true, 'La sucursal es obligatoria'],
    immutable: true
  },
  cantidad: {
    type: Number,
    default: 0,
    min: [0, 'La existencia no puede ser negativa'],
    validate: entero
  },
  // Mínimo propio de esta sucursal; si no tiene, se usa el stockMinimo del producto
  minimo: {
    type: Number,
    min: [0, 'El mínimo no puede ser negativo'],
    max: [100000, 'El mínimo es demasiado alto'],
    validate: entero
  },
  // Dónde se guarda dentro de la sucursal, por ejemplo "Gaveta 3"
  ubicacion: {
    type: String,
    trim: true,
    maxlength: [60, 'La ubicación no puede pasar de 60 caracteres']
  }
}, { timestamps: true });

// Un solo registro por producto y sucursal (también evita duplicados si llegan dos entradas a la vez)
existenciaSchema.index({ organizacionId: 1, productoId: 1, sucursalId: 1 }, { unique: true });
// Existencias de una sucursal
existenciaSchema.index({ organizacionId: 1, sucursalId: 1 });

module.exports = mongoose.model('Existencia', existenciaSchema, 'existencias');
