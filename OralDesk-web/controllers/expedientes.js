const Expediente = require('../models/expediente');
const { HttpError } = require('../middlewares/errorHandler');
const { deMiOrganizacion } = require('../utils/organizacion');
const { leerId, leerTextoOpcional, cargarPaciente, exigirActivo } = require('../utils/clinico');
const { PIEZAS, ESTADOS_PIEZA } = require('../utils/odontograma');

const MAX_ELEMENTOS_LISTA = 30;
const MAX_ADICIONALES = 20;
const HISTORIAL_VISIBLE = 50; // la bitácora completa se conserva; la pantalla muestra lo más reciente

// Lo que se devuelve cuando el paciente todavía no tiene expediente (no se guarda hasta que se registre algo)
const antecedentesVacios = () => ({ alergias: [], padecimientos: [], medicamentos: [], notas: '', adicionales: [] });

// Una lista de textos: sin vacíos ni repetidos (sin importar mayúsculas)
function leerLista(valor, nombre) {
  if (!Array.isArray(valor)) throw new HttpError(400, `${nombre} debe ser una lista`);
  const vistos = new Set();
  const lista = [];
  for (const elemento of valor) {
    if (typeof elemento !== 'string') throw new HttpError(400, `${nombre} solo puede tener textos`);
    const texto = elemento.trim().replace(/\s+/g, ' ');
    if (!texto) continue;
    if (texto.length > 100) throw new HttpError(400, `Cada elemento de ${nombre.toLowerCase()} puede tener hasta 100 caracteres`);
    const clave = texto.toLowerCase();
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    lista.push(texto);
  }
  if (lista.length > MAX_ELEMENTOS_LISTA) throw new HttpError(400, `${nombre} no puede tener más de ${MAX_ELEMENTOS_LISTA} elementos`);
  return lista;
}

function leerAdicionales(valor) {
  if (!Array.isArray(valor)) throw new HttpError(400, 'Los campos adicionales deben ser una lista');
  if (valor.length > MAX_ADICIONALES) throw new HttpError(400, `No puede haber más de ${MAX_ADICIONALES} campos adicionales`);
  const nombres = new Set();
  return valor.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new HttpError(400, 'Un campo adicional no es válido');
    const { campo, valor: contenido } = item;
    if (typeof campo !== 'string' || typeof contenido !== 'string') throw new HttpError(400, 'Cada campo adicional necesita nombre y valor, en texto');
    const nombre = campo.trim().replace(/\s+/g, ' ');
    const dato = contenido.trim().replace(/\s+/g, ' ');
    if (!nombre || !dato) throw new HttpError(400, 'Cada campo adicional necesita nombre y valor');
    if (nombre.length > 40) throw new HttpError(400, 'El nombre de un campo adicional no puede pasar de 40 caracteres');
    if (dato.length > 200) throw new HttpError(400, 'El valor de un campo adicional no puede pasar de 200 caracteres');
    if (nombres.has(nombre.toLowerCase())) throw new HttpError(400, `El campo adicional "${nombre}" está repetido`);
    nombres.add(nombre.toLowerCase());
    return { campo: nombre, valor: dato };
  });
}

function leerPieza(valor) {
  const numero = /^\d{2}$/.test(String(valor)) ? Number(valor) : NaN;
  if (!PIEZAS.includes(numero)) throw new HttpError(400, 'La pieza dental no es válida (usa la numeración FDI, por ejemplo 11 o 48)');
  return numero;
}

// Arma lo que ve la pantalla: datos del paciente y su expediente (o uno vacío si aún no existe)
async function armarRespuesta(req, paciente) {
  const expediente = await Expediente.findOne(deMiOrganizacion(req, { pacienteId: paciente._id }))
    .select({ historial: { $slice: -HISTORIAL_VISIBLE }, __v: 0 })
    .populate('historial.usuarioId', 'nombre')
    .lean();

  return {
    paciente: {
      _id: paciente._id,
      nombre: paciente.nombre,
      apellidos: paciente.apellidos,
      fechaNacimiento: paciente.fechaNacimiento,
      edad: paciente.edad,
      activo: paciente.activo
    },
    existe: !!expediente,
    antecedentes: { ...antecedentesVacios(), ...((expediente && expediente.antecedentes) || {}) },
    piezas: (expediente && expediente.piezas) || [],
    historial: ((expediente && expediente.historial) || []).slice().reverse(), // lo más reciente primero
    actualizadoEn: expediente ? expediente.updatedAt : null
  };
}

// READ: GET /api/expedientes/:pacienteId
async function obtener(req, res, next) {
  try {
    const paciente = await cargarPaciente(req, leerId(req.params.pacienteId, 'El paciente'));
    res.status(200).json(await armarRespuesta(req, paciente));
  } catch (error) {
    next(error);
  }
}

// UPDATE: PUT /api/expedientes/:pacienteId/antecedentes
// Cuerpo: cualquiera de { alergias, padecimientos, medicamentos, notas, adicionales }; solo se cambia lo que se mande
async function actualizarAntecedentes(req, res, next) {
  try {
    const pacienteId = leerId(req.params.pacienteId, 'El paciente');
    const b = req.body || {};
    const cambios = {};
    const tocados = [];

    for (const [campo, nombre] of [['alergias', 'Las alergias'], ['padecimientos', 'Los padecimientos'], ['medicamentos', 'Los medicamentos']]) {
      if (b[campo] === undefined) continue;
      cambios['antecedentes.' + campo] = leerLista(b[campo], nombre);
      tocados.push(campo);
    }
    if (b.notas !== undefined) {
      cambios['antecedentes.notas'] = leerTextoOpcional(b.notas, 'Las notas', 1000) || '';
      tocados.push('notas');
    }
    if (b.adicionales !== undefined) {
      cambios['antecedentes.adicionales'] = leerAdicionales(b.adicionales);
      tocados.push('campos adicionales');
    }
    if (!tocados.length) throw new HttpError(400, 'Indica al menos un dato de los antecedentes para actualizar');

    const paciente = await cargarPaciente(req, pacienteId);
    exigirActivo(paciente);

    // upsert: el expediente se crea con el primer dato que se registre. update (no save) para no pisar cambios simultáneos.
    const guardar = () => Expediente.findOneAndUpdate(
      deMiOrganizacion(req, { pacienteId }),
      {
        $set: cambios,
        $push: { historial: { fecha: new Date(), usuarioId: req.usuario.id, seccion: 'antecedentes', detalle: 'Actualizó: ' + tocados.join(', ') } }
      },
      { upsert: true, runValidators: true, setDefaultsOnInsert: false }
    );
    try {
      await guardar();
    } catch (error) {
      // Otra petición creó el expediente justo antes (índice único): ahora ya existe, se reintenta una vez
      if (error.code !== 11000) throw error;
      await guardar();
    }
    res.status(200).json(await armarRespuesta(req, paciente));
  } catch (error) {
    next(error);
  }
}

// UPDATE: PUT /api/expedientes/:pacienteId/odontograma/:pieza   Cuerpo: { estado, notas? }
// estado "sano" quita el registro de la pieza
async function actualizarPieza(req, res, next) {
  try {
    const pacienteId = leerId(req.params.pacienteId, 'El paciente');
    const numero = leerPieza(req.params.pieza);
    const b = req.body || {};
    if (typeof b.estado !== 'string' || !ESTADOS_PIEZA.includes(b.estado)) {
      throw new HttpError(400, 'El estado de la pieza no es válido. Opciones: ' + ESTADOS_PIEZA.join(', '));
    }
    const notas = leerTextoOpcional(b.notas, 'Las notas de la pieza', 300);

    const paciente = await cargarPaciente(req, pacienteId);
    exigirActivo(paciente);

    const filtro = deMiOrganizacion(req, { pacienteId });
    const cambio = {
      fecha: new Date(), usuarioId: req.usuario.id, seccion: 'odontograma',
      detalle: `Pieza ${numero}: ${b.estado.replace('_', ' ')}`
    };

    if (b.estado === 'sano') {
      await Expediente.updateOne({ ...filtro, 'piezas.numero': numero }, { $pull: { piezas: { numero } }, $push: { historial: cambio } });
    } else {
      const pieza = { numero, estado: b.estado, actualizadaPor: req.usuario.id, actualizadaEn: new Date() };
      if (notas) pieza.notas = notas;

      // 1) Si la pieza ya estaba registrada, se reemplaza
      const reemplazar = () => Expediente.updateOne(
        { ...filtro, 'piezas.numero': numero },
        { $set: { 'piezas.$': pieza }, $push: { historial: cambio } },
        { runValidators: true }
      );
      // 2) Si no, se agrega (y se crea el expediente si hace falta). El filtro $ne evita duplicar la pieza.
      const agregar = () => Expediente.updateOne(
        { ...filtro, 'piezas.numero': { $ne: numero } },
        { $push: { piezas: pieza, historial: cambio } },
        { upsert: true, runValidators: true, setDefaultsOnInsert: false }
      );

      // Si otra petición crea el expediente al mismo tiempo (otra pieza, o los antecedentes), este upsert choca con el índice único (11000).
      // Entonces el expediente ya existe y se vuelve a intentar desde el principio: reemplazar la pieza o agregarla.
      let guardada = false;
      for (let intento = 0; intento < 3 && !guardada; intento++) {
        if ((await reemplazar()).matchedCount > 0) { guardada = true; break; }
        try {
          await agregar();
          guardada = true;
        } catch (error) {
          if (error.code !== 11000) throw error;
        }
      }
      if (!guardada) throw new HttpError(409, 'Otra persona está editando este expediente ➜ Intenta de nuevo');
    }
    res.status(200).json(await armarRespuesta(req, paciente));
  } catch (error) {
    next(error);
  }
}

module.exports = { obtener, actualizarAntecedentes, actualizarPieza };