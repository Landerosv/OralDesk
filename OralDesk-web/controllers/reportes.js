const mongoose = require('mongoose');
const Sucursal = require('../models/sucursal');
const Cita = require('../models/cita');
const Consulta = require('../models/consulta');
const MovimientoCuenta = require('../models/movimientoCuenta');
const Movimiento = require('../models/movimiento');
const Existencia = require('../models/existencia');
const Producto = require('../models/producto');
const Usuario = require('../models/usuario');
const { HttpError } = require('../middlewares/errorHandler');
const { deMiOrganizacion } = require('../utils/organizacion');
const { leerId } = require('../utils/clinico');
const { aPesos } = require('../utils/dinero');
const { leerDia, diaSiguiente, inicioDelDia, diaEnZona, ZONA_POR_DEFECTO } = require('../utils/fechas');
const { aCsv } = require('../utils/csv');

const MAX_DIAS = 366;       // un periodo más largo haría lenta la consulta
const MAX_FILAS = 5000;     // tope de filas de un reporte
const ESTADOS_CITA = ['pendiente', 'confirmada', 'atendida', 'cancelada', 'noAsistio'];
const METODOS = ['efectivo', 'tarjeta', 'transferencia'];

const oid = (v) => new mongoose.Types.ObjectId(String(v)); // aggregate no convierte los ids solo

// Reportes de solo lectura. Cada uno recibe el periodo (en días, AAAA-MM-DD) y las sucursales, y devuelve
// { columnas, filas, totales }. El periodo se interpreta en la zona horaria de CADA sucursal, igual que el corte de caja.
// Cada reporte consulta sucursal por sucursal: pocas consultas pequeñas y cada una con su propio rango de fechas.

function rangoDe(sucursal, desde, hasta) {
  return { $gte: inicioDelDia(desde, 'La fecha "desde"', sucursal.zonaHoraria), $lt: inicioDelDia(diaSiguiente(hasta), 'La fecha "hasta"', sucursal.zonaHoraria) };
}

const REPORTES = {
  // ---------- Citas: por sucursal y dentista, según su estado ----------
  citas: {
    titulo: 'Citas',
    columnas: [
      { clave: 'sucursal', titulo: 'Sucursal', tipo: 'texto' },
      { clave: 'dentista', titulo: 'Dentista', tipo: 'texto' },
      { clave: 'total', titulo: 'Total', tipo: 'numero' },
      { clave: 'pendiente', titulo: 'Pendientes', tipo: 'numero' },
      { clave: 'confirmada', titulo: 'Confirmadas', tipo: 'numero' },
      { clave: 'atendida', titulo: 'Atendidas', tipo: 'numero' },
      { clave: 'cancelada', titulo: 'Canceladas', tipo: 'numero' },
      { clave: 'noAsistio', titulo: 'No asistió', tipo: 'numero' }
    ],
    async generar(req, sucursales, desde, hasta) {
      const filas = [];
      for (const s of sucursales) {
        const grupos = await Cita.aggregate([
          { $match: { organizacionId: oid(req.usuario.organizacionId), sucursalId: oid(s._id), inicio: rangoDe(s, desde, hasta) } },
          { $group: { _id: { dentista: '$dentistaId', estado: '$estado' }, n: { $sum: 1 } } }
        ]);
        const ids = [...new Set(grupos.map((g) => String(g._id.dentista)))];
        const dentistas = ids.length ? await Usuario.find(deMiOrganizacion(req, { _id: { $in: ids } })).select('nombre') : [];
        const nombre = (id) => (dentistas.find((d) => String(d._id) === id) || {}).nombre || '(usuario eliminado)';
        const porDentista = {};
        for (const g of grupos) {
          const k = String(g._id.dentista);
          porDentista[k] = porDentista[k] || { sucursal: s.nombre, dentista: nombre(k), total: 0, ...Object.fromEntries(ESTADOS_CITA.map((e) => [e, 0])) };
          if (ESTADOS_CITA.includes(g._id.estado)) porDentista[k][g._id.estado] += g.n;
          porDentista[k].total += g.n;
        }
        filas.push(...Object.values(porDentista).sort((a, b) => a.dentista.localeCompare(b.dentista, 'es')));
      }
      const totales = { sucursal: 'TOTAL', dentista: '', total: 0, ...Object.fromEntries(ESTADOS_CITA.map((e) => [e, 0])) };
      for (const f of filas) for (const k of ['total', ...ESTADOS_CITA]) totales[k] += f[k];
      return { filas, totales };
    }
  },

  // ---------- Ingresos: lo cobrado por método de pago, igual que el corte de caja pero por periodo ----------
  ingresos: {
    titulo: 'Ingresos',
    columnas: [
      { clave: 'sucursal', titulo: 'Sucursal', tipo: 'texto' },
      { clave: 'efectivo', titulo: 'Efectivo', tipo: 'dinero' },
      { clave: 'tarjeta', titulo: 'Tarjeta', tipo: 'dinero' },
      { clave: 'transferencia', titulo: 'Transferencia', tipo: 'dinero' },
      { clave: 'numPagos', titulo: 'Pagos', tipo: 'numero' },
      { clave: 'correcciones', titulo: 'Correcciones', tipo: 'dinero' },
      { clave: 'total', titulo: 'Total neto', tipo: 'dinero' }
    ],
    async generar(req, sucursales, desde, hasta) {
      const filas = [];
      for (const s of sucursales) {
        const rango = rangoDe(s, desde, hasta);
        const org = oid(req.usuario.organizacionId);
        const suc = oid(s._id);
        const pagos = await MovimientoCuenta.aggregate([
          { $match: { organizacionId: org, sucursalId: suc, tipo: 'pago', fecha: rango } },
          { $group: { _id: '$metodo', total: { $sum: '$montoCentavos' }, n: { $sum: 1 } } }
        ]);
        const correcciones = await MovimientoCuenta.aggregate([
          { $match: { organizacionId: org, sucursalId: suc, tipo: 'ajuste', sentido: 'aumenta', referenciaId: { $exists: true }, fecha: rango } },
          { $lookup: { from: 'movimientoscuenta', localField: 'referenciaId', foreignField: '_id', as: 'original' } },
          { $unwind: '$original' },
          { $match: { 'original.tipo': 'pago' } },
          { $group: { _id: '$original.metodo', total: { $sum: '$montoCentavos' }, n: { $sum: 1 } } }
        ]);
        const fila = { sucursal: s.nombre, numPagos: 0, correcciones: 0, total: 0 };
        let totalCent = 0;
        let corrCent = 0;
        for (const m of METODOS) {
          const a = (pagos.find((x) => x._id === m) || { total: 0, n: 0 });
          const b = (correcciones.find((x) => x._id === m) || { total: 0 });
          fila[m] = aPesos(a.total - b.total); // neto del método
          fila.numPagos += a.n;
          totalCent += a.total - b.total;
          corrCent += b.total;
        }
        fila.correcciones = aPesos(corrCent);
        fila.total = aPesos(totalCent);
        filas.push(fila);
      }
      // Los totales se suman en centavos para que no aparezcan errores de decimales
      const suma = (k) => Math.round(filas.reduce((t, f) => t + Math.round(f[k] * 100), 0)) / 100;
      return { filas, totales: { sucursal: 'TOTAL', efectivo: suma('efectivo'), tarjeta: suma('tarjeta'), transferencia: suma('transferencia'), numPagos: filas.reduce((t, f) => t + f.numPagos, 0), correcciones: suma('correcciones'), total: suma('total') } };
    }
  },

  // ---------- Tratamientos: cuántas veces se realizó cada uno en las consultas ----------
  tratamientos: {
    titulo: 'Tratamientos',
    columnas: [
      { clave: 'sucursal', titulo: 'Sucursal', tipo: 'texto' },
      { clave: 'tratamiento', titulo: 'Tratamiento', tipo: 'texto' },
      { clave: 'veces', titulo: 'Veces', tipo: 'numero' },
      { clave: 'piezas', titulo: 'Piezas tratadas', tipo: 'numero' }
    ],
    async generar(req, sucursales, desde, hasta) {
      const filas = [];
      for (const s of sucursales) {
        const grupos = await Consulta.aggregate([
          { $match: { organizacionId: oid(req.usuario.organizacionId), sucursalId: oid(s._id), fecha: rangoDe(s, desde, hasta) } },
          { $unwind: '$tratamientos' },
          { $group: { _id: { $trim: { input: '$tratamientos.descripcion' } }, veces: { $sum: 1 }, piezas: { $sum: { $size: { $ifNull: ['$tratamientos.piezas', []] } } } } },
          { $limit: MAX_FILAS }
        ]);
        // "Limpieza", "LIMPIEZA" y "limpieza " son el mismo tratamiento. Se junta aquí y no en Mongo, porque $toLower de Mongo
        // solo convierte bien las letras sin acento (no sabría que "EXTRACCIÓN" y "Extracción" son lo mismo).
        const juntos = new Map();
        for (const g of grupos) {
          const clave = String(g._id).trim().toLocaleLowerCase('es');
          const x = juntos.get(clave) || { veces: 0, piezas: 0 };
          x.veces += g.veces;
          x.piezas += g.piezas;
          juntos.set(clave, x);
        }
        const nuevas = [...juntos.entries()].map(([clave, x]) => ({ sucursal: s.nombre, tratamiento: clave.charAt(0).toLocaleUpperCase('es') + clave.slice(1), veces: x.veces, piezas: x.piezas }));
        nuevas.sort((p, q) => q.veces - p.veces || p.tratamiento.localeCompare(q.tratamiento, 'es'));
        filas.push(...nuevas);
      }
      return { filas, totales: { sucursal: 'TOTAL', tratamiento: '', veces: filas.reduce((t, f) => t + f.veces, 0), piezas: filas.reduce((t, f) => t + f.piezas, 0) } };
    }
  },

  // ---------- Inventario: movimientos del periodo y existencia actual, por sucursal y producto ----------
  inventario: {
    titulo: 'Inventario',
    columnas: [
      { clave: 'sucursal', titulo: 'Sucursal', tipo: 'texto' },
      { clave: 'codigo', titulo: 'Código', tipo: 'texto' },
      { clave: 'producto', titulo: 'Producto', tipo: 'texto' },
      { clave: 'unidad', titulo: 'Unidad', tipo: 'texto' },
      { clave: 'entradas', titulo: 'Entradas', tipo: 'numero' },
      { clave: 'salidas', titulo: 'Salidas', tipo: 'numero' },
      { clave: 'ajustes', titulo: 'Ajustes (neto)', tipo: 'numero' },
      { clave: 'existencia', titulo: 'Existencia actual', tipo: 'numero' },
      { clave: 'costo', titulo: 'Costo unitario', tipo: 'dinero' },
      { clave: 'valor', titulo: 'Valor actual', tipo: 'dinero' }
    ],
    async generar(req, sucursales, desde, hasta) {
      const filas = [];
      for (const s of sucursales) {
        const suc = oid(s._id);
        // Cada movimiento afecta a una sucursal; el traspaso afecta a dos (sale de una y entra a la otra)
        const grupos = await Movimiento.aggregate([
          { $match: { organizacionId: oid(req.usuario.organizacionId), createdAt: rangoDe(s, desde, hasta), $or: [{ sucursalId: suc }, { sucursalDestinoId: suc }] } },
          { $project: {
            productoId: 1,
            efectos: { $concatArrays: [
              [{ s: '$sucursalId',
                e: { $cond: [{ $eq: ['$tipo', 'entrada'] }, '$cantidad', 0] },
                o: { $cond: [{ $in: ['$tipo', ['salida', 'traspaso']] }, '$cantidad', 0] },
                a: { $cond: [{ $eq: ['$tipo', 'ajuste'] }, { $subtract: ['$existenciaDespues', '$existenciaAntes'] }, 0] } }],
              { $cond: [{ $eq: ['$tipo', 'traspaso'] }, [{ s: '$sucursalDestinoId', e: '$cantidad', o: 0, a: 0 }], []] }
            ] }
          } },
          { $unwind: '$efectos' },
          { $match: { 'efectos.s': suc } },
          { $group: { _id: '$productoId', entradas: { $sum: '$efectos.e' }, salidas: { $sum: '$efectos.o' }, ajustes: { $sum: '$efectos.a' } } }
        ]);
        const existencias = await Existencia.find(deMiOrganizacion(req, { sucursalId: s._id })).select('productoId cantidad');
        const ids = [...new Set([...grupos.map((g) => String(g._id)), ...existencias.filter((x) => x.cantidad > 0).map((x) => String(x.productoId))])];
        const productos = ids.length ? await Producto.find(deMiOrganizacion(req, { _id: { $in: ids } })).select('codigo nombre unidad costo') : [];
        const nuevas = ids.map((id) => {
          const p = productos.find((x) => String(x._id) === id) || {};
          const g = grupos.find((x) => String(x._id) === id) || { entradas: 0, salidas: 0, ajustes: 0 };
          const ex = existencias.find((x) => String(x.productoId) === id);
          const existencia = ex ? ex.cantidad : 0;
          const costo = typeof p.costo === 'number' ? p.costo : 0;
          return { sucursal: s.nombre, codigo: p.codigo || '', producto: p.nombre || '(producto eliminado)', unidad: p.unidad || '', entradas: g.entradas, salidas: g.salidas, ajustes: g.ajustes, existencia, costo, valor: Math.round(existencia * costo * 100) / 100 };
        });
        nuevas.sort((a, b) => a.producto.localeCompare(b.producto, 'es'));
        filas.push(...nuevas);
      }
      const suma = (k) => filas.reduce((t, f) => t + f[k], 0);
      return { filas: filas.slice(0, MAX_FILAS), totales: { sucursal: 'TOTAL', codigo: '', producto: '', unidad: '', entradas: suma('entradas'), salidas: suma('salidas'), ajustes: suma('ajustes'), existencia: suma('existencia'), costo: null, valor: Math.round(suma('valor') * 100) / 100 } };
    }
  }
};

// Periodo: si no se manda, es el mes en curso hasta hoy
function leerPeriodo(q) {
  const hoy = diaEnZona(new Date(), ZONA_POR_DEFECTO);
  const desde = q.desde === undefined ? hoy.slice(0, 8) + '01' : leerDia(q.desde, 'La fecha "desde"');
  const hasta = q.hasta === undefined ? hoy : leerDia(q.hasta, 'La fecha "hasta"');
  if (desde > hasta) throw new HttpError(400, 'La fecha "hasta" no puede ser anterior a "desde"');
  const dias = Math.round((new Date(hasta + 'T00:00:00Z') - new Date(desde + 'T00:00:00Z')) / 86400000) + 1;
  if (dias > MAX_DIAS) throw new HttpError(400, `El periodo no puede pasar de ${MAX_DIAS} días`);
  return { desde, hasta };
}

// GET /api/reportes/:tipo?desde=AAAA-MM-DD&hasta=AAAA-MM-DD&sucursalId=...&formato=json|csv
// Sin sucursalId, es el consolidado de todas las sucursales de la clínica.
async function generar(req, res, next) {
  try {
    const reporte = Object.prototype.hasOwnProperty.call(REPORTES, req.params.tipo) ? REPORTES[req.params.tipo] : null;
    if (!reporte) throw new HttpError(404, 'Ese reporte no existe. Opciones: ' + Object.keys(REPORTES).join(', '));
    const formato = req.query.formato === undefined ? 'json' : req.query.formato;
    if (formato !== 'json' && formato !== 'csv') throw new HttpError(400, 'El formato debe ser json o csv');
    const { desde, hasta } = leerPeriodo(req.query);

    let sucursales;
    if (req.query.sucursalId !== undefined) {
      const s = await Sucursal.findOne(deMiOrganizacion(req, { _id: leerId(req.query.sucursalId, 'La sucursal') })).select('nombre zonaHoraria');
      if (!s) throw new HttpError(404, 'La sucursal no existe');
      sucursales = [s];
    } else {
      sucursales = await Sucursal.find(deMiOrganizacion(req)).sort({ nombre: 1 }).select('nombre zonaHoraria');
    }

    const { filas, totales } = await reporte.generar(req, sucursales, desde, hasta);
    const nombreArchivo = `reporte-${req.params.tipo}-${desde}_${hasta}`;
    if (formato === 'csv') {
      res.set('Content-Type', 'text/csv; charset=utf-8');
      res.set('Content-Disposition', `attachment; filename="${nombreArchivo}.csv"`);
      res.set('Cache-Control', 'no-store');
      return res.status(200).send(aCsv(reporte.columnas, filas, totales));
    }
    res.set('Cache-Control', 'no-store');
    res.status(200).json({
      tipo: req.params.tipo, titulo: reporte.titulo, desde, hasta,
      sucursales: sucursales.map((s) => ({ _id: s._id, nombre: s.nombre })),
      consolidado: req.query.sucursalId === undefined,
      columnas: reporte.columnas, filas, totales, generadoEn: new Date().toISOString()
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { generar, REPORTES };
