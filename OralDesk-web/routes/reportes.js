const { Router } = require('express');
const verificarToken = require('../middlewares/verificarToken');
const permitirRoles = require('../middlewares/permitirRoles');
const { generar } = require('../controllers/reportes');

const router = Router();

// Reportes: solo el propietario (en el ERS, el administrador general y el gerente; aquí no existe el rol de gerente).
// Son de solo lectura: solo hay GET.
router.use(verificarToken, permitirRoles('propietario'));
router.get('/:tipo', generar);

module.exports = router;
