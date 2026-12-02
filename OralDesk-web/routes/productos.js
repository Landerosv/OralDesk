const { Router } = require('express');
const verificarToken = require('../middlewares/verificarToken');
const permitirRoles = require('../middlewares/permitirRoles');
const { opciones, crear, listar, obtener, actualizar, desactivar } = require('../controllers/productos');

const router = Router();

router.use(verificarToken); // todas las rutas de este archivo exigen token

// Consultar el catálogo: cualquier trabajador (el personal registra entradas y salidas)
router.get('/opciones', permitirRoles('propietario', 'personal'), opciones); // antes de /:id
router.get('/', permitirRoles('propietario', 'personal'), listar);
router.get('/:id', permitirRoles('propietario', 'personal'), obtener);

// Crear, editar y desactivar productos del catálogo: solo el propietario
router.post('/', permitirRoles('propietario'), crear);
router.put('/:id', permitirRoles('propietario'), actualizar);
router.delete('/:id', permitirRoles('propietario'), desactivar);

module.exports = router;
