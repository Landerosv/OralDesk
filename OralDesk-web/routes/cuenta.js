const { Router } = require('express');
const verificarToken = require('../middlewares/verificarToken');
const permitirRoles = require('../middlewares/permitirRoles');
const { obtenerCuenta, actualizarPerfil, cerrarSesiones, actualizarOrganizacion } = require('../controllers/cuenta');

const router = Router();

router.use(verificarToken); // cualquier usuario con sesión; todo se aplica a SU propia cuenta

router.get('/', obtenerCuenta);
router.put('/', actualizarPerfil);
router.post('/cerrar-sesiones', cerrarSesiones);
router.put('/organizacion', permitirRoles('propietario'), actualizarOrganizacion);

module.exports = router;