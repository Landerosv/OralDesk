const mongoose = require('mongoose');
const Producto = require('../models/producto');
const Existencia = require('../models/existencia');
const Movimiento = require('../models/movimiento');
const Sucursal = require('../models/sucursal');
const Cita = require('../models/cita');
const { HttpError } = require('../middlewares/errorHandler');
const { deMiOrganizacion } = require('../utils/organizacion');

const REGEX_ID = /^[0-9a-f]{24}$/i;
const MAX_CANTIDAD = 100000;
const DIAS_MAS_USADOS = 30;

// Datos relacionados que se devuelven con cada movimiento (populate)
const RELACIONES = [
  { path: 'productoId', select: 'codigo nombre unidad' },
  { path: 'sucursalId', select: 'nombre zonaHoraria' },
  { path: 'sucursalDestinoId', select: 'nombre' },
  { path: 'usuarioId', select: 'nombre' },
  { path: 'citaId', select: 'inicio fin motivo' }
];

  // aggregate() no convierte tipos solo: los ids se pasan como ObjectId
  const oid = (id) => new mongoose.Types.ObjectId(id);

  function leerId(valor, campo) {
    if (typeof valor !== 'string' || !REGEX_ID.test(valor)) {
      throw new HttpError(400, `El campo ${campo} no es un identificador válido`);
    }
    return valor;
  }

  function leerEntero(valor, campo, min) {
    if (typeof valor !== 'number' || !Number.isInteger(valor) || valor < min || valor > MAX_CANTIDAD) {
      throw new HttpError(400, `${campo} debe ser un número entero entre ${min} y ${MAX_CANTIDAD}`);
    }
    return valor;
  }

  function leerCosto(valor) {
    if (valor === undefined || valor === null || valor === '') return undefined;
    if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0 || valor > 1000000
        || Math.abs(valor * 100 - Math.round(valor * 100)) > 1e-6) {
      throw new HttpError(400, 'El costo unitario debe ser un número de 0 en adelante, con máximo 2 decimales');
    }
    return valor;
  }

  function leerMotivo(tipo, valor) {
    if (typeof valor !== 'string' || !Movimiento.MOTIVOS[tipo].includes(valor)) {
      throw new HttpError(400, `El motivo debe ser uno de: ${Movimiento.MOTIVOS[tipo].join(', ')}`);
    }
    return valor;
  }

  function leerNota(valor) {
    if (valor === undefined || valor === null) return undefined;
    if (typeof valor !== 'string') throw new HttpError(400, 'La nota debe ser texto');
    return valor.trim() ? valor : undefined;
  }

  function leerNumero(valor, defecto, min, max) {
    const n = parseInt(valor, 10);
    if (Number.isNaN(n)) return defecto;
    return Math.min(Math.max(n, min), max);
  }

  // AAAA-MM-DD a la medianoche en la hora local del servidor
  function leerFechaLocal(valor, campo) {
    const texto = String(valor);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) throw new HttpError(400, `${campo} debe tener el formato AAAA-MM-DD`);
    const [a, m, d] = texto.split('-').map(Number);
    const fecha = new Date(a, m - 1, d);
    if (fecha.getFullYear() !== a || fecha.getMonth() !== m - 1 || fecha.getDate() !== d) {
      throw new HttpError(400, `${campo} no es válida`);
    }
    return fecha;
  }

  const escapar = (texto) => String(texto).trim().slice(0, 50).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // ---------- Validaciones dentro de la transacción ----------

  async function validarProducto(req, productoId, session) {
    const producto = await Producto.findOne(deMiOrganizacion(req, { _id: productoId }))
      .session(session).select('activo nombre unidad costo');
    if (!producto) throw new HttpError(400, 'El producto no existe');
    if (!producto.activo) throw new HttpError(409, 'El producto está desactivado');
    return producto;
  }

  async function validarSucursal(req, sucursalId, session, nombreCampo = 'La sucursal') {
    const sucursal = await Sucursal.findOne(deMiOrganizacion(req, { _id: sucursalId }))
      .session(session).select('activo nombre');
    if (!sucursal) throw new HttpError(400, `${nombreCampo} no existe`);
    if (!sucursal.activo) throw new HttpError(409, `${nombreCampo} está desactivada`);
    return sucursal;
  }

  // Suma a la existencia; si el producto nunca había estado en esa sucursal, crea el registro (upsert)
  async function meter(req, productoId, sucursalId, cantidad, session) {
    const existencia = await Existencia.findOneAndUpdate(
      deMiOrganizacion(req, { productoId, sucursalId }),
      { $inc: { cantidad } },
      { session, upsert: true, returnDocument: 'after', setDefaultsOnInsert: false }
    );
    return { antes: existencia.cantidad - cantidad, despues: existencia.cantidad };
  }

  // Resta de la existencia solo si alcanza. La condición va dentro de la misma operación,
  // así dos salidas al mismo tiempo nunca dejan la existencia en negativo.
  async function sacar(req, producto, sucursalId, cantidad, session) {
    const existencia = await Existencia.findOneAndUpdate(
      deMiOrganizacion(req, { productoId: producto._id, sucursalId, cantidad: { $gte: cantidad } }),
      { $inc: { cantidad: -cantidad } },
      { session, returnDocument: 'after' }
    );
    if (!existencia) {
      const actual = await Existencia.findOne(deMiOrganizacion(req, { productoId: producto._id, sucursalId }))
        .session(session).select('cantidad');
      const hay = actual ? actual.cantidad : 0;
      throw new HttpError(409, `No hay suficiente existencia: hay ${hay} ${producto.unidad}(s) y se pidieron ${cantidad}`);
    }
    return { antes: existencia.cantidad + cantidad, despues: existencia.cantidad };
  }

  async function guardarMovimiento(req, datos, session) {
    const [movimiento] = await Movimiento.create([{
      ...datos,
      organizacionId: req.usuario.organizacionId,
      usuarioId: req.usuario.id // quién lo registró sale del token
    }], { session });
    return movimiento;
  }

  // Ejecuta los pasos en una transacción: o se guarda todo (existencias + movimiento) o nada
  async function enTransaccion(pasos) {
    let resultado;
    await mongoose.connection.transaction(async (session) => {
      resultado = await pasos(session);
    });
    return resultado;
  }

  async function responderMovimiento(res, movimiento) {
    await movimiento.populate(RELACIONES);
    res.status(201).json(movimiento);
  }

  // ---------- Movimientos ----------

  // POST /api/inventario/entradas  { productoId, sucursalId, cantidad, motivo, costoUnitario?, nota? }
  async function entrada(req, res, next) {
    try {
      const body = req.body || {};
      const productoId = leerId(body.productoId, 'productoId');
      const sucursalId = leerId(body.sucursalId, 'sucursalId');
      const cantidad = leerEntero(body.cantidad, 'La cantidad', 1);
      const motivo = leerMotivo('entrada', body.motivo);
      const costoUnitario = leerCosto(body.costoUnitario);
      const nota = leerNota(body.nota);

      const movimiento = await enTransaccion(async (session) => {
        const producto = await validarProducto(req, productoId, session);
        await validarSucursal(req, sucursalId, session);
        const { antes, despues } = await meter(req, productoId, sucursalId, cantidad, session);

        // Si la compra trae costo, se vuelve el costo actual del producto
        if (costoUnitario !== undefined && costoUnitario !== producto.costo) {
          producto.costo = costoUnitario;
          await producto.save({ session });
        }
        return guardarMovimiento(req, {
          tipo: 'entrada', motivo, productoId, sucursalId, cantidad,
          existenciaAntes: antes, existenciaDespues: despues,
          costoUnitario: costoUnitario !== undefined ? costoUnitario : producto.costo,
          nota
        }, session);
      });
      await responderMovimiento(res, movimiento);
    } catch (error) {
      next(error);
    }
  }

  // POST /api/inventario/salidas  { productoId, sucursalId, cantidad, motivo, citaId?, nota? }
  async function salida(req, res, next) {
    try {
      const body = req.body || {};
      const productoId = leerId(body.productoId, 'productoId');
      const sucursalId = leerId(body.sucursalId, 'sucursalId');
      const cantidad = leerEntero(body.cantidad, 'La cantidad', 1);
      const motivo = leerMotivo('salida', body.motivo);
      const nota = leerNota(body.nota);
      let citaId;
      if (body.citaId !== undefined && body.citaId !== null && body.citaId !== '') {
        if (motivo !== 'uso_consulta') throw new HttpError(400, 'Solo las salidas por uso en consulta se ligan a una cita');
        citaId = leerId(body.citaId, 'citaId');
      }

      const movimiento = await enTransaccion(async (session) => {
        const producto = await validarProducto(req, productoId, session);
        await validarSucursal(req, sucursalId, session);
        if (citaId) {
          const cita = await Cita.findOne(deMiOrganizacion(req, { _id: citaId })).session(session).select('sucursalId estado');
          if (!cita) throw new HttpError(400, 'La cita no existe');
          if (String(cita.sucursalId) !== sucursalId) throw new HttpError(400, 'La cita es de otra sucursal');
          if (['cancelada', 'noAsistio'].includes(cita.estado)) throw new HttpError(409, 'La cita fue cancelada o el paciente no asistió');
        }
        const { antes, despues } = await sacar(req, producto, sucursalId, cantidad, session);
        return guardarMovimiento(req, {
          tipo: 'salida', motivo, productoId, sucursalId, cantidad, citaId,
          existenciaAntes: antes, existenciaDespues: despues, nota
        }, session);
      });
      await responderMovimiento(res, movimiento);
    } catch (error) {
      next(error);
    }
  }

  // POST /api/inventario/traspasos  { productoId, sucursalOrigenId, sucursalDestinoId, cantidad, nota? }
  async function traspaso(req, res, next) {
    try {
      const body = req.body || {};
      const productoId = leerId(body.productoId, 'productoId');
      const origenId = leerId(body.sucursalOrigenId, 'sucursalOrigenId');
      const destinoId = leerId(body.sucursalDestinoId, 'sucursalDestinoId');
      const cantidad = leerEntero(body.cantidad, 'La cantidad', 1);
      const nota = leerNota(body.nota);
      if (origenId === destinoId) throw new HttpError(400, 'La sucursal de destino debe ser distinta a la de origen');

      const movimiento = await enTransaccion(async (session) => {
        const producto = await validarProducto(req, productoId, session);
        await validarSucursal(req, origenId, session, 'La sucursal de origen');
        await validarSucursal(req, destinoId, session, 'La sucursal de destino');
        // Las dos existencias cambian juntas: si algo falla, ninguna se modifica
        const origen = await sacar(req, producto, origenId, cantidad, session);
        const destino = await meter(req, productoId, destinoId, cantidad, session);
        return guardarMovimiento(req, {
          tipo: 'traspaso', motivo: 'traspaso', productoId, cantidad,
          sucursalId: origenId, sucursalDestinoId: destinoId,
          existenciaAntes: origen.antes, existenciaDespues: origen.despues,
          destinoAntes: destino.antes, destinoDespues: destino.despues,
          nota
        }, session);
      });
      await responderMovimiento(res, movimiento);
    } catch (error) {
      next(error);
    }
  }

  // POST /api/inventario/ajustes  { productoId, sucursalId, cantidadReal, nota }  (solo propietario)
  // Deja la existencia igual a lo que se contó físicamente
  async function ajuste(req, res, next) {
    try {
      const body = req.body || {};
      const productoId = leerId(body.productoId, 'productoId');
      const sucursalId = leerId(body.sucursalId, 'sucursalId');
      const cantidadReal = leerEntero(body.cantidadReal, 'La cantidad contada', 0);
      const nota = leerNota(body.nota);
      if (!nota) throw new HttpError(400, 'Explica en la nota por qué se ajusta la existencia');

      const movimiento = await enTransaccion(async (session) => {
        const producto = await validarProducto(req, productoId, session);
        await validarSucursal(req, sucursalId, session);
        const actual = await Existencia.findOne(deMiOrganizacion(req, { productoId, sucursalId }))
          .session(session).select('cantidad');
        const antes = actual ? actual.cantidad : 0;
        if (antes === cantidadReal) {
          throw new HttpError(400, `La existencia ya es ${antes} ${producto.unidad}(s); no hay nada que ajustar`);
        }
        await Existencia.findOneAndUpdate(
          deMiOrganizacion(req, { productoId, sucursalId }),
          { $set: { cantidad: cantidadReal } },
          { session, upsert: true, setDefaultsOnInsert: false }
        );
        return guardarMovimiento(req, {
          tipo: 'ajuste', motivo: 'conteo_fisico', productoId, sucursalId,
          cantidad: Math.abs(cantidadReal - antes),
          existenciaAntes: antes, existenciaDespues: cantidadReal, nota
        }, session);
      });
      await responderMovimiento(res, movimiento);
    } catch (error) {
      next(error);
    }
  }

  // GET /api/inventario/movimientos?productoId=&sucursalId=&tipo=&desde=&hasta=&pagina=&limite=
  async function movimientos(req, res, next) {
    try {
      const pagina = leerNumero(req.query.pagina, 1, 1, 1000000);
      const limite = leerNumero(req.query.limite, 20, 1, 100);

      const filtro = deMiOrganizacion(req);
      if (req.query.productoId) filtro.productoId = leerId(String(req.query.productoId), 'productoId');
      if (req.query.sucursalId) {
        // Una sucursal aparece en sus propios movimientos y en los traspasos que recibe
        const sucursalId = leerId(String(req.query.sucursalId), 'sucursalId');
        filtro.$or = [{ sucursalId }, { sucursalDestinoId: sucursalId }];
      }
      if (req.query.tipo) {
        const tipo = String(req.query.tipo);
        if (!Movimiento.TIPOS.includes(tipo)) throw new HttpError(400, 'El tipo de movimiento no es válido');
        filtro.tipo = tipo;
      }
      if (req.query.desde || req.query.hasta) {
        filtro.createdAt = {};
        if (req.query.desde) filtro.createdAt.$gte = leerFechaLocal(req.query.desde, 'La fecha "desde"');
        if (req.query.hasta) {
          const hasta = leerFechaLocal(req.query.hasta, 'La fecha "hasta"');
          hasta.setDate(hasta.getDate() + 1); // incluye todo el día "hasta"
          filtro.createdAt.$lt = hasta;
        }
        if (filtro.createdAt.$gte && filtro.createdAt.$lt && filtro.createdAt.$gte >= filtro.createdAt.$lt) {
          throw new HttpError(400, 'La fecha "desde" no puede ser posterior a la fecha "hasta"');
        }
      }

      const [datos, total] = await Promise.all([
        Movimiento.find(filtro)
          .populate(RELACIONES)
          .sort({ createdAt: -1, _id: -1 }) // lo más reciente primero
          .skip((pagina - 1) * limite)
          .limit(limite)
          .select('-__v'),
        Movimiento.countDocuments(filtro)
      ]);
      res.status(200).json({ datos, pagina, limite, total, paginas: Math.ceil(total / limite) });
    } catch (error) {
      next(error);
    }
  }

  // ---------- Existencias ----------

  // GET /api/inventario/existencias?sucursalId=&productoId=&categoria=&buscar=&estado=bajo|agotado&pagina=&limite=
  // Une existencias con productos y sucursales ($lookup) y calcula el mínimo, si está bajo y su valor
  async function existencias(req, res, next) {
    try {
      const pagina = leerNumero(req.query.pagina, 1, 1, 1000000);
      const limite = leerNumero(req.query.limite, 20, 1, 100);

      const inicio = { organizacionId: oid(req.usuario.organizacionId) };
      if (req.query.sucursalId) inicio.sucursalId = oid(leerId(String(req.query.sucursalId), 'sucursalId'));
      if (req.query.productoId) inicio.productoId = oid(leerId(String(req.query.productoId), 'productoId'));

      const deProducto = { 'producto.activo': true };
      if (req.query.categoria) {
        const categoria = String(req.query.categoria);
        if (!Producto.CATEGORIAS.includes(categoria)) throw new HttpError(400, 'La categoría no es válida');
        deProducto['producto.categoria'] = categoria;
      }
      if (req.query.buscar) {
        const patron = { $regex: escapar(req.query.buscar), $options: 'i' };
        deProducto.$or = [{ 'producto.nombre': patron }, { 'producto.codigo': patron }];
      }

      const porEstado = {};
      if (req.query.estado === 'bajo') porEstado.bajoMinimo = true;
      else if (req.query.estado === 'agotado') porEstado.cantidad = 0;
      else if (req.query.estado) throw new HttpError(400, 'El estado debe ser "bajo" o "agotado"');

      const [resultado] = await Existencia.aggregate([
        { $match: inicio },
        { $lookup: { from: 'productos', localField: 'productoId', foreignField: '_id', as: 'producto' } },
        { $unwind: '$producto' },
        { $match: deProducto },
        { $lookup: { from: 'sucursales', localField: 'sucursalId', foreignField: '_id', as: 'sucursal' } },
        { $unwind: '$sucursal' },
        { $match: { 'sucursal.activo': true } },
        // Si la existencia no tiene mínimo propio, se usa el del producto
        { $addFields: { minimoEfectivo: { $ifNull: ['$minimo', '$producto.stockMinimo'] } } },
        {
          $addFields: {
            bajoMinimo: { $and: [{ $gt: ['$minimoEfectivo', 0] }, { $lte: ['$cantidad', '$minimoEfectivo'] }] },
            valor: { $round: [{ $multiply: ['$cantidad', '$producto.costo'] }, 2] }
          }
        },
        { $match: porEstado },
        {
          $project: {
            cantidad: 1, minimo: 1, minimoEfectivo: 1, ubicacion: 1, bajoMinimo: 1, valor: 1, updatedAt: 1,
            producto: { _id: 1, codigo: 1, nombre: 1, categoria: 1, unidad: 1, costo: 1, stockMinimo: 1 },
            sucursal: { _id: 1, nombre: 1 }
          }
        },
        {
          $facet: {
            datos: [
              { $sort: { 'producto.nombre': 1, 'sucursal.nombre': 1, _id: 1 } },
              { $skip: (pagina - 1) * limite },
              { $limit: limite }
            ],
            conteo: [{ $count: 'total' }]
          }
        }
      ]).collation({ locale: 'es', strength: 1 });

      const total = resultado.conteo.length ? resultado.conteo[0].total : 0;
      res.status(200).json({ datos: resultado.datos, pagina, limite, total, paginas: Math.ceil(total / limite) });
    } catch (error) {
      next(error);
    }
  }

  // PUT /api/inventario/existencias/:id  { minimo?, ubicacion? }  (solo propietario)
  // minimo: null = volver a usar el mínimo del producto
  async function configurarExistencia(req, res, next) {
    try {
      const existencia = await Existencia.findOne(deMiOrganizacion(req, { _id: req.params.id }));
      if (!existencia) throw new HttpError(404, 'Existencia no encontrada');

      const body = req.body || {};
      let cambios = 0;
      if (body.minimo !== undefined) {
        existencia.minimo = body.minimo === null ? undefined : leerEntero(body.minimo, 'El mínimo', 0);
        cambios++;
      }
      if (body.ubicacion !== undefined) {
        if (body.ubicacion !== null && typeof body.ubicacion !== 'string') throw new HttpError(400, 'La ubicación debe ser texto');
        existencia.ubicacion = body.ubicacion && body.ubicacion.trim() ? body.ubicacion : undefined;
        cambios++;
      }
      if (!cambios) throw new HttpError(400, 'No se envió ningún campo para actualizar');

      await existencia.save();
      res.status(200).json(existencia);
    } catch (error) {
      next(error);
    }
  }

  // GET /api/inventario/resumen?sucursalId=
  // Valor del inventario por sucursal y los productos con más salidas en los últimos 30 días
  async function resumen(req, res, next) {
    try {
      const filtro = { organizacionId: oid(req.usuario.organizacionId) };
      if (req.query.sucursalId) filtro.sucursalId = oid(leerId(String(req.query.sucursalId), 'sucursalId'));
      const desde = new Date(Date.now() - DIAS_MAS_USADOS * 24 * 60 * 60 * 1000);

      const [porSucursal, masUsados] = await Promise.all([
        Existencia.aggregate([
          { $match: filtro },
          { $lookup: { from: 'productos', localField: 'productoId', foreignField: '_id', as: 'producto' } },
          { $unwind: '$producto' },
          { $match: { 'producto.activo': true } },
          { $addFields: { minimoEfectivo: { $ifNull: ['$minimo', '$producto.stockMinimo'] } } },
          {
            $group: {
              _id: '$sucursalId',
              productos: { $sum: { $cond: [{ $gt: ['$cantidad', 0] }, 1, 0] } },
              unidades: { $sum: '$cantidad' },
              valor: { $sum: { $multiply: ['$cantidad', '$producto.costo'] } },
              bajoMinimo: {
                $sum: { $cond: [{ $and: [{ $gt: ['$minimoEfectivo', 0] }, { $lte: ['$cantidad', '$minimoEfectivo'] }] }, 1, 0] }
              },
              agotados: { $sum: { $cond: [{ $eq: ['$cantidad', 0] }, 1, 0] } }
            }
          },
          { $lookup: { from: 'sucursales', localField: '_id', foreignField: '_id', as: 'sucursal' } },
          { $unwind: '$sucursal' },
          { $match: { 'sucursal.activo': true } },
          {
            $project: {
              _id: 0, sucursalId: '$_id', nombre: '$sucursal.nombre',
              productos: 1, unidades: 1, bajoMinimo: 1, agotados: 1, valor: { $round: ['$valor', 2] }
            }
          },
          { $sort: { nombre: 1 } }
        ]),
        Movimiento.aggregate([
          { $match: { ...filtro, tipo: 'salida', createdAt: { $gte: desde } } },
          { $group: { _id: '$productoId', cantidad: { $sum: '$cantidad' }, salidas: { $sum: 1 } } },
          { $sort: { cantidad: -1 } },
          { $limit: 5 },
          { $lookup: { from: 'productos', localField: '_id', foreignField: '_id', as: 'producto' } },
          { $unwind: '$producto' },
          { $project: { _id: 0, productoId: '$_id', codigo: '$producto.codigo', nombre: '$producto.nombre', unidad: '$producto.unidad', cantidad: 1, salidas: 1 } }
        ])
      ]);

      const totales = porSucursal.reduce((t, s) => ({
        valor: Math.round((t.valor + s.valor) * 100) / 100,
        bajoMinimo: t.bajoMinimo + s.bajoMinimo,
        agotados: t.agotados + s.agotados
      }), { valor: 0, bajoMinimo: 0, agotados: 0 });

      res.status(200).json({ totales, porSucursal, masUsados, diasMasUsados: DIAS_MAS_USADOS });
    } catch (error) {
      next(error);
    }
  }

  module.exports = {
    entrada, salida, traspaso, ajuste, movimientos,
    existencias, configurarExistencia, resumen
  };
