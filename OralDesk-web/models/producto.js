const mongoose = require('mongoose');

const limpiar = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v);
const colacion = { locale: 'es', strength: 1 }; // ignora mayúsculas y acentos

const CATEGORIAS = ['material', 'instrumental', 'medicamento', 'desechable', 'limpieza', 'oficina', 'otro'];
// Las cantidades del inventario se manejan en enteros de esta unidad
const UNIDADES = ['pieza', 'caja', 'paquete', 'frasco', 'tubo', 'jeringa', 'cartucho', 'rollo', 'par', 'juego'];

// Catálogo: QUÉ productos maneja la clínica. Las cantidades van en Existencia (una por sucursal)
const productoSchema = new mongoose.Schema({
  organizacionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Organizacion',
    required: [true, 'La organización es obligatoria'],
    immutable: true
  },
  codigo: {
    type: String,
    required: [true, 'El código es obligatorio'],
    trim: true,
    uppercase: true,
    match: [/^[A-Z0-9-]{2,20}$/, 'El código debe tener de 2 a 20 caracteres: letras, números o guiones']
  },
  nombre: {
    type: String,
    required: [true, 'El nombre es obligatorio'],
    trim: true,
    set: limpiar,
    maxlength: [100, 'El nombre no puede pasar de 100 caracteres'],
    match: [/\p{L}/u, 'El nombre debe contener al menos una letra']
  },
  descripcion: {
    type: String,
    trim: true,
    set: limpiar,
    maxlength: [300, 'La descripción no puede pasar de 300 caracteres']
  },
  categoria: {
    type: String,
    required: [true, 'La categoría es obligatoria'],
    enum: { values: CATEGORIAS, message: 'La categoría "{VALUE}" no es válida' }
  },
  unidad: {
    type: String,
    required: [true, 'La unidad es obligatoria'],
    enum: { values: UNIDADES, message: 'La unidad "{VALUE}" no es válida' }
  },
  // Último costo unitario conocido; se actualiza al registrar una entrada con costo
  costo: {
    type: Number,
    default: 0,
    min: [0, 'El costo no puede ser negativo'],
    max: [1000000, 'El costo es demasiado alto'],
    validate: {
      validator: (v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6,
      message: 'El costo puede tener máximo 2 decimales'
    }
  },
  // Mínimo por defecto en cada sucursal (cada existencia puede tener el suyo)
  stockMinimo: {
    type: Number,
    default: 0,
    min: [0, 'El mínimo no puede ser negativo'],
    max: [100000, 'El mínimo es demasiado alto'],
    validate: { validator: Number.isInteger, message: 'El mínimo debe ser un número entero' }
  },
  activo: { type: Boolean, default: true }
}, { timestamps: true });

// El código no se repite dentro de una clínica
productoSchema.index({ organizacionId: 1, codigo: 1 }, { unique: true });
// Lista del catálogo ordenada por nombre
productoSchema.index({ organizacionId: 1, activo: 1, nombre: 1 }, { collation: colacion });

productoSchema.statics.CATEGORIAS = CATEGORIAS;
productoSchema.statics.UNIDADES = UNIDADES;

module.exports = mongoose.model('Producto', productoSchema, 'productos');
