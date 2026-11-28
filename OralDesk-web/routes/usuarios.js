const { Router } = require('express');
const verificarToken = require('../middlewares/verificarToken');
const permitirRoles = require('../middlewares/permitirRoles');
const { crear, listar, obtener, actualizar, desactivar } = require('../controllers/usuarios');

const router = Router();

// Todo este módulo es solo para el propietario
router.use(verificarToken, permitirRoles('propietario'));

router.get('/', listar);
router.get('/:id', obtener);
router.post('/', crear);
router.put('/:id', actualizar);
router.delete('/:id', desactivar);

module.exports = router;