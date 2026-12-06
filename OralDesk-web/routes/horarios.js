const { Router } = require('express');
const verificarToken = require('../middlewares/verificarToken');
const permitirRoles = require('../middlewares/permitirRoles');
const { guardar, listar, eliminar } = require('../controllers/horarios');

const router = Router();
router.use(verificarToken);

// Consultar: el personal necesita ver cuándo atiende cada dentista
router.get('/', permitirRoles('propietario', 'personal'), listar);
// Asignar, cambiar y quitar horarios: solo el propietario
router.put('/', permitirRoles('propietario'), guardar);
router.delete('/:id', permitirRoles('propietario'), eliminar);

module.exports = router;
