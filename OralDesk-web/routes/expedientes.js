const { Router } = require('express');
const verificarToken = require('../middlewares/verificarToken');
const permitirRoles = require('../middlewares/permitirRoles');
const permitirClinico = require('../middlewares/permitirClinico');
const { obtener, actualizarAntecedentes, actualizarPieza } = require('../controllers/expedientes');

const router = Router();

// Información clínica: solo el propietario y los dentistas. Recepción no entra.
router.use(verificarToken, permitirRoles('propietario', 'personal'), permitirClinico);

router.get('/:pacienteId', obtener);
router.put('/:pacienteId/antecedentes', actualizarAntecedentes);
router.put('/:pacienteId/odontograma/:pieza', actualizarPieza);

module.exports = router;
