const { Router } = require('express');
const verificarToken = require('../middlewares/verificarToken');
const permitirRoles = require('../middlewares/permitirRoles');
const { crear, listar, obtener, actualizar, cancelar, resumen, catalogos } = require('../controllers/citas');

const router = Router();

// Cualquier trabajador de la clínica puede agendar y consultar citas
router.use(verificarToken, permitirRoles('propietario', 'personal'));

// Las rutas fijas van antes de /:id, si no Express las tomaría como un id
router.get('/catalogos', catalogos);
router.get('/resumen', resumen);

router.get('/', listar);
router.get('/:id', obtener);
router.post('/', crear);
router.put('/:id', actualizar);
router.delete('/:id', cancelar);

module.exports = router;
