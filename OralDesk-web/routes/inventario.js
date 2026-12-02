const { Router } = require('express');
const verificarToken = require('../middlewares/verificarToken');
const permitirRoles = require('../middlewares/permitirRoles');
const {
  entrada, salida, traspaso, ajuste, movimientos,
  existencias, configurarExistencia, resumen
} = require('../controllers/inventario');

const router = Router();

// Cualquier trabajador de la clínica consulta y mueve inventario
router.use(verificarToken, permitirRoles('propietario', 'personal'));

// Consultas
router.get('/existencias', existencias);
router.get('/movimientos', movimientos);
router.get('/resumen', resumen);

// Movimientos (cada uno actualiza las existencias en una transacción)
router.post('/entradas', entrada);
router.post('/salidas', salida);
router.post('/traspasos', traspaso);

// Corregir la existencia y configurar mínimos: solo el propietario
router.post('/ajustes', permitirRoles('propietario'), ajuste);
router.put('/existencias/:id', permitirRoles('propietario'), configurarExistencia);

module.exports = router;
