const { Router } = require('express');
const verificarToken = require('../middlewares/verificarToken');
const permitirRoles = require('../middlewares/permitirRoles');
const {
  crearCargo, crearPago, crearAjuste, verCuenta, listarMovimientos, obtenerMovimiento, listarSaldos
} = require('../controllers/cuentas');

const router = Router();

// Cobros: el propietario y todo el personal (recepción incluida)
router.use(verificarToken, permitirRoles('propietario', 'personal'));

router.get('/', listarSaldos);
router.get('/:pacienteId', verCuenta);
router.get('/:pacienteId/movimientos', listarMovimientos);
router.get('/:pacienteId/movimientos/:id', obtenerMovimiento);
router.post('/:pacienteId/cargos', crearCargo);
router.post('/:pacienteId/pagos', crearPago);
router.post('/:pacienteId/ajustes', crearAjuste);
// No hay PUT ni DELETE: los movimientos no se editan ni se borran, solo se corrigen con un ajuste (RN-07)

module.exports = router;
