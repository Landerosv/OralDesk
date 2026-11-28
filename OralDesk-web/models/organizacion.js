
  const mongoose = require('mongoose');

  const organizacionSchema = new mongoose.Schema({
    nombre: {
      type: String,
      required: [true, 'El nombre de la organización es obligatorio'],
      trim: true,
      set: (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v),
      maxlength: [100, 'El nombre no puede pasar de 100 caracteres'],
      match: [/\p{L}/u, 'El nombre debe contener al menos una letra']
    },
      activo: { type: Boolean, default: true }
  }, { timestamps: true });

  module.exports = mongoose.model('Organizacion', organizacionSchema, 'organizaciones');