const { Router } = require('express');
const verificarToken = require('../middlewares/verificarToken');
const permitirRoles = require('../middlewares/permitirRoles');
const { crear, listar, disponibilidad, obtener, actualizar, cambiarEstado, catalogos, resumen } = require('../controllers/citas');

const router = Router();

// Cualquier trabajador de la clínica (en una microempresa es la misma persona)
router.use(verificarToken, permitirRoles('propietario', 'personal'));

// Las rutas con nombre fijo van ANTES de '/:id'; si no, Express las confunde con un id
router.get('/disponibilidad', disponibilidad);
router.get('/catalogos', catalogos);
router.get('/resumen', resumen);
router.get('/', listar);
router.get('/:id', obtener);
router.post('/', crear);
router.put('/:id/estado', cambiarEstado);
router.put('/:id', actualizar);

module.exports = router;