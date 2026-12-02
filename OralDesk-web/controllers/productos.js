const mongoose = require('mongoose');
const Producto = require('../models/producto');
const Existencia = require('../models/existencia');
const { HttpError } = require('../middlewares/errorHandler');
const { deMiOrganizacion } = require('../utils/organizacion');

const COLACION = { locale: 'es', strength: 1 }; // ignora mayúsculas y acentos
const TEXTOS = ['codigo', 'nombre', 'categoria', 'unidad'];
const NUMEROS = ['costo', 'stockMinimo'];

  function leerNumero(valor, defecto, min, max) {
    const n = parseInt(valor, 10);
    if (Number.isNaN(n)) return defecto;
    return Math.min(Math.max(n, min), max);
  }

  // Solo estos campos se aceptan del cliente; el organizacionId sale del token
  function tomarCampos(body) {
    const datos = {};
    for (const campo of TEXTOS) {
      if (body[campo] === undefined) continue;
      if (typeof body[campo] !== 'string') throw new HttpError(400, `El campo ${campo} debe ser texto`);
      datos[campo] = body[campo];
    }
    for (const campo of NUMEROS) {
      if (body[campo] === undefined) continue;
      if (typeof body[campo] !== 'number' || !Number.isFinite(body[campo])) {
        throw new HttpError(400, `El campo ${campo} debe ser un número`);
      }
      datos[campo] = body[campo];
    }
    if (body.descripcion !== undefined) {
      if (body.descripcion !== null && typeof body.descripcion !== 'string') {
        throw new HttpError(400, 'La descripción debe ser texto');
      }
      datos.descripcion = body.descripcion && body.descripcion.trim() ? body.descripcion : undefined; // vacío = sin descripción
    }
    if (body.activo !== undefined) {
      if (typeof body.activo !== 'boolean') throw new HttpError(400, 'activo debe ser verdadero o falso');
      datos.activo = body.activo;
    }
    return datos;
  }

  // El error de índice único se traduce a un mensaje claro
  function traducirDuplicado(error, codigo) {
    if (error.code === 11000) return new HttpError(409, `Ya existe un producto con el código ${codigo}`);
    return error;
  }

  // Suma lo que hay de cada producto en todas las sucursales (una sola consulta para toda la página)
  async function existenciasTotales(req, ids) {
    if (!ids.length) return new Map();
    const filas = await Existencia.aggregate([
      { $match: { organizacionId: new mongoose.Types.ObjectId(req.usuario.organizacionId), productoId: { $in: ids } } },
      { $group: { _id: '$productoId', total: { $sum: '$cantidad' } } }
    ]);
    return new Map(filas.map((f) => [String(f._id), f.total]));
  }

  // GET /api/productos/opciones: listas para los selects de la pantalla
  function opciones(req, res) {
    res.status(200).json({ categorias: Producto.CATEGORIAS, unidades: Producto.UNIDADES });
  }

  // CREATE: POST /api/productos
  async function crear(req, res, next) {
    let producto;
    try {
      producto = new Producto({
        ...tomarCampos(req.body || {}),
        organizacionId: req.usuario.organizacionId
      });
      await producto.save();
      res.status(201).json(producto);
    } catch (error) {
      next(traducirDuplicado(error, producto && producto.codigo));
    }
  }

  // READ (lista paginada): GET /api/productos?pagina=1&limite=20&activo=true&categoria=material&buscar=guantes
  async function listar(req, res, next) {
    try {
      const pagina = leerNumero(req.query.pagina, 1, 1, 1000000);
      const limite = leerNumero(req.query.limite, 20, 1, 100);

      const filtro = deMiOrganizacion(req);
      if (req.query.activo === 'true') filtro.activo = true;
      if (req.query.activo === 'false') filtro.activo = false;
      if (req.query.categoria) {
        const categoria = String(req.query.categoria);
        if (!Producto.CATEGORIAS.includes(categoria)) throw new HttpError(400, 'La categoría no es válida');
        filtro.categoria = categoria;
      }
      if (req.query.buscar) {
        // Se escapan los símbolos especiales para que el texto se busque tal cual
        const texto = String(req.query.buscar).trim().slice(0, 50).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const patron = { $regex: texto, $options: 'i' };
        filtro.$or = [{ codigo: patron }, { nombre: patron }];
      }

      const [productos, total] = await Promise.all([
        Producto.find(filtro)
          .collation(COLACION)
          .sort({ nombre: 1, _id: 1 })
          .skip((pagina - 1) * limite)
          .limit(limite)
          .select('-__v'),
        Producto.countDocuments(filtro)
      ]);

      // A cada producto se le agrega cuánto hay en total entre todas las sucursales
      const totales = await existenciasTotales(req, productos.map((p) => p._id));
      const datos = productos.map((p) => ({ ...p.toJSON(), existenciaTotal: totales.get(String(p._id)) || 0 }));

      res.status(200).json({ datos, pagina, limite, total, paginas: Math.ceil(total / limite) });
    } catch (error) {
      next(error);
    }
  }

  // READ (uno): GET /api/productos/:id  (incluye la existencia en cada sucursal)
  async function obtener(req, res, next) {
    try {
      const producto = await Producto.findOne(deMiOrganizacion(req, { _id: req.params.id })).select('-__v');
      if (!producto) throw new HttpError(404, 'Producto no encontrado');
      const existencias = await Existencia.find(deMiOrganizacion(req, { productoId: producto._id }))
        .populate({ path: 'sucursalId', select: 'nombre activo' })
        .select('sucursalId cantidad minimo ubicacion');
      res.status(200).json({ ...producto.toJSON(), existencias });
    } catch (error) {
      next(error);
    }
  }

  // UPDATE: PUT /api/productos/:id  (también sirve para reactivar con { "activo": true })
  async function actualizar(req, res, next) {
    let producto;
    try {
      producto = await Producto.findOne(deMiOrganizacion(req, { _id: req.params.id }));
      if (!producto) throw new HttpError(404, 'Producto no encontrado');

      const datos = tomarCampos(req.body || {});
      if (Object.keys(datos).length === 0) {
        throw new HttpError(400, 'No se envió ningún campo para actualizar');
      }
      if (datos.activo === false && producto.activo) await validarSinExistencia(req, producto);
      Object.assign(producto, datos);
      await producto.save();
      res.status(200).json(producto);
    } catch (error) {
      next(traducirDuplicado(error, producto && producto.codigo));
    }
  }

  // Un producto con piezas en alguna sucursal no se puede dar de baja: primero se sacan o se ajustan
  async function validarSinExistencia(req, producto) {
    const totales = await existenciasTotales(req, [producto._id]);
    const total = totales.get(String(producto._id)) || 0;
    if (total > 0) {
      throw new HttpError(409, `Todavía hay ${total} ${producto.unidad}(s) de este producto en las sucursales. Regístralas como salida o haz un ajuste antes de desactivarlo.`);
    }
  }

  // DELETE: DELETE /api/productos/:id  (no borra: desactiva, para conservar el historial)
  async function desactivar(req, res, next) {
    try {
      const producto = await Producto.findOne(deMiOrganizacion(req, { _id: req.params.id }));
      if (!producto) throw new HttpError(404, 'Producto no encontrado');
      if (!producto.activo) throw new HttpError(409, 'El producto ya está desactivado');
      await validarSinExistencia(req, producto);

      producto.activo = false;
      await producto.save();
      res.status(200).json({ msg: 'Producto desactivado' });
    } catch (error) {
      next(error);
    }
  }

  module.exports = { opciones, crear, listar, obtener, actualizar, desactivar };
