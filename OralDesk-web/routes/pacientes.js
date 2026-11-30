const { Router } = require('express');
const verificarToken = require('../middlewares/verificarToken');
const permitirRoles = require('../middlewares/permitirRoles');
const { crear, listar, obtener, actualizar, desactivar } = require('../controllers/pacientes');

const router = Router();

// Cualquier trabajador de la clínica; los datos clínicos irán en rutas aparte, solo para dentistas
router.use(verificarToken, permitirRoles('propietario', 'personal'));

router.get('/', listar);
router.get('/:id', obtener);
router.post('/', crear);
router.put('/:id', actualizar);
router.delete('/:id', desactivar);

module.exports = router;