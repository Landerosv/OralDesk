const mongoose = require('mongoose');

const usuarioSchema = new mongoose.Schema({
    nombre: {
      type: String,
      required: [true, 'El nombre es obligatorio'],
      trim: true,
      set: (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v),
      maxlength: [80, 'El nombre no puede pasar de 80 caracteres'],
      match: [/\p{L}/u, 'El nombre debe contener al menos una letra']
    },
  correo: {
    type: String,
    required: [true, 'El correo es obligatorio'],
    unique: true,
    lowercase: true,
    trim: true,
    maxlength: [254, 'El correo no puede pasar de 254 caracteres'],
    match: [/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'El correo no tiene un formato válido']
  },
  password: { type: String, required: [true, 'La contraseña es obligatoria'], select: false },
  rol: { type: String, enum: ['propietario', 'personal'], default: 'personal' },
  esDentista: { type: Boolean, default: false },
    
  organizacionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Organizacion',
    required: [true, 'La organización es obligatoria'],
    immutable: true, // un usuario no puede cambiarse de organización después de creado
    index: true
  },
  passwordCambiadoEn: { type: Date },
  activo: { type: Boolean, default: true },
  // Contador interno: se incrementa al guardar horarios para que dos cambios simultáneos del mismo dentista se atiendan uno por uno
  horariosVersion: { type: Number, default: 0, select: false },
  intentosFallidos: { type: Number, default: 0 },
  bloqueadoHasta: { type: Date },
  // Recuperación de contraseña: solo se guarda el hash del enlace, nunca el enlace mismo
  restablecerHash: { type: String, select: false },
  restablecerExpira: { type: Date, select: false },
  restablecerSolicitadoEn: { type: Date, select: false }
}, { timestamps: true });

// Nunca devolver datos internos de seguridad en las respuestas
usuarioSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.password;
    delete ret.horariosVersion;
    delete ret.intentosFallidos;
    delete ret.bloqueadoHasta;
    delete ret.restablecerHash;
    delete ret.restablecerExpira;
    delete ret.restablecerSolicitadoEn;
    return ret;
  }
});



module.exports = mongoose.model('Usuario', usuarioSchema, 'usuarios');