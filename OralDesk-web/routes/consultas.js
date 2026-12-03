const { Router } = require('express');
const verificarToken = require('../middlewares/verificarToken');
const permitirRoles = require('../middlewares/permitirRoles');
const permitirClinico = require('../middlewares/permitirClinico');
const { crear, listar, obtener, corregir } = require('../controllers/consultas');

const router = Router();

// Información clínica: solo el propietario y los dentistas. Recepción no entra.
router.use(verificarToken, permitirRoles('propietario', 'personal'), permitirClinico);

router.get('/', listar);
router.post('/', crear);
router.get('/:id', obtener);
// No hay PUT ni DELETE: las consultas no se editan ni se borran, solo se corrigen con una nota
router.post('/:id/correcciones', corregir);

module.exports = router;
