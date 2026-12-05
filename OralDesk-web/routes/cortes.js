const { Router } = require('express');
const verificarToken = require('../middlewares/verificarToken');
const permitirRoles = require('../middlewares/permitirRoles');
const { verDia, cerrar, listar, obtener } = require('../controllers/cortes');

const router = Router();

// Corte de caja: el propietario y el personal (quien cobra es quien cierra)
router.use(verificarToken, permitirRoles('propietario', 'personal'));

router.get('/', listar);
router.get('/dia', verDia);
router.get('/:id', obtener);
router.post('/', cerrar);
// No hay PUT ni DELETE: un corte cerrado no se modifica (RN-07)

module.exports = router;
