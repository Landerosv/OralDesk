const sesion = validarAcceso();
const esPropietario = sesion && sesion.usuario.rol === 'propietario';
if (sesion && !esPropietario) window.location.replace('principal.html');

const tabla = $('tabla');
const contador = $('contador');
const formFiltro = $('formFiltro');
const dialogoUsuario = $('dialogoUsuario');
const form = $('formUsuario');
const campos = form.elements;
const btnNuevo = $('btnNuevo');
const btnGuardar = $('btnGuardar');
const btnCancelar = $('btnCancelar');
const COLUMNAS = 6;

const COLUMNAS_ESQUELETO = [
  { ancho: 10 },
  { ancho: 14 },
  { ancho: 5 },
  { ancho: 2 },
  { ancho: 3 },
  { circulos: 2 }
];

let idEditando = null;
let turno = 0;
let guardando = false;
let cambiandoEstado = false;

const hayTexto = (campo) => campo.value.trim() !== '';
const nombreValido = (campo) => tieneLetra(campo.value.trim()) && campo.value.trim().length <= 80;
const correoValido = (campo) => hayTexto(campo) && !campo.validity.typeMismatch && campo.value.trim().length <= 254;
const passwordValida = (campo) => (idEditando && !campo.value) ||
  (campo.value.length >= 8 && campo.value.length <= 72);

const REGLA_NOMBRE = {
  campo: campos.nombre,
  valido: nombreValido,
  texto: (campo) => {
    if (!hayTexto(campo)) return 'Escribe el nombre del usuario';
    if (!tieneLetra(campo.value)) return 'El nombre debe contener al menos una letra';
    return 'El nombre puede tener hasta 80 caracteres';
  }
};

const REGLAS = [
  REGLA_NOMBRE,
  {
    campo: campos.correo,
    valido: correoValido,
    texto: 'Escribe un correo electrónico válido'
  },
  {
    campo: campos.password,
    valido: passwordValida,
    texto: 'La contraseña debe tener entre 8 y 72 caracteres'
  },
  {
    campo: campos.password2,
    valido: (campo) => campo.value === campos.password.value,
    texto: 'Las contraseñas no coinciden'
  }
];

for (const regla of REGLAS) Globos.vincular(regla.campo, regla);

campos.nombre.addEventListener('input', () => {
  if (hayTexto(campos.nombre) && !nombreValido(campos.nombre)) {
    Globos.mostrar(campos.nombre, REGLA_NOMBRE.texto(campos.nombre));
  } else {
    Globos.ocultar(campos.nombre);
  }
});

function limpiarGlobos() {
  for (const regla of REGLAS) Globos.ocultar(regla.campo);
}

function abrirFormulario(usuario = null) {
  if (guardando || dialogoUsuario.open) return;

  form.reset();
  limpiarGlobos();
  idEditando = usuario?._id ?? null;

  if (usuario) {
    campos.nombre.value = usuario.nombre;
    campos.correo.value = usuario.correo;
    campos.esDentista.checked = usuario.esDentista;
  }

  campos.password.required = campos.password2.required = !usuario;
  $('tituloForm').textContent = usuario ? 'Editar usuario' : 'Nuevo usuario';
  $('textoPassword').textContent = usuario ? 'Contraseña nueva' : 'Contraseña';
  $('ayudaPassword').textContent = usuario
    ? 'Déjala vacía para conservar la contraseña actual.'
    : 'De 8 a 72 caracteres.';
  btnGuardar.textContent = usuario ? 'Guardar cambios' : 'Crear usuario';

  dialogoUsuario.showModal();
  Globos.enfocar(campos.nombre);
}

function crearFila(usuario) {
  const fila = document.createElement('tr');
  crearCelda(fila, usuario.nombre);
  crearCelda(fila, usuario.correo);
  crearCelda(fila, usuario.rol);
  crearCelda(fila, usuario.esDentista ? 'Sí' : 'No');
  crearCelda(fila, usuario.activo ? 'Activo' : 'Inactivo', 'ayuda');

  const acciones = document.createElement('div');
  acciones.className = 'acciones';

  if (usuario.rol !== 'propietario') {
    acciones.append(
      crearBotonIcono('editar', 'Editar', usuario.nombre, () => abrirFormulario(usuario)),
      usuario.activo
        ? crearBotonIcono('desactivar', 'Desactivar', usuario.nombre, () => cambiarEstado(usuario))
        : crearBotonIcono('reactivar', 'Reactivar', usuario.nombre, () => cambiarEstado(usuario))
    );
  }

  crearCelda(fila, acciones);
  return fila;
}

function mostrarErrorTabla(texto, silencioso) {
  Aviso.mostrar(texto);

  if (!silencioso || tabla.querySelector('.esqueleto-fila')) {
    tabla.replaceChildren();
    contador.textContent = '';
    filaVacia(tabla, COLUMNAS, texto);
  }
}

async function cargarUsuarios(silencioso = false) {
  if (!esPropietario) return;

  const consulta = ++turno;
  if (!silencioso) {
    Esqueleto.tabla(tabla, 6, COLUMNAS_ESQUELETO);
    Esqueleto.texto(contador);
  }

  const params = new URLSearchParams();
  const buscar = formFiltro.elements.buscar.value.trim();
  const activo = formFiltro.elements.activo.value;
  if (buscar) params.set('buscar', buscar);
  if (activo) params.set('activo', activo);

  try {
    const r = await api('/api/usuarios?' + params);
    if (consulta !== turno) return;

    if (!r.ok) {
      mostrarErrorTabla(r.datos?.msg || 'No se pudieron cargar los usuarios', silencioso);
      return;
    }

    tabla.replaceChildren(...r.datos.map(crearFila));
    const total = r.datos.length;
    contador.textContent = total ? total + (total === 1 ? ' usuario' : ' usuarios') : '';

    if (!total) filaVacia(tabla, COLUMNAS, 'No hay usuarios que coincidan');
  } catch {
    if (consulta === turno) mostrarErrorTabla(ERROR_RED, silencioso);
  }
}

async function cambiarEstado(usuario) {
  if (cambiandoEstado) return;
  cambiandoEstado = true;

  try {
    if (usuario.activo) {
      const aceptado = await confirmar(
        '¿Desactivar a ' + usuario.nombre + '? Perderá el acceso de inmediato.',
        { titulo: 'Desactivar usuario', aceptar: 'Desactivar' }
      );
      if (!aceptado) return;
    }

    const url = '/api/usuarios/' + encodeURIComponent(usuario._id);
    const r = usuario.activo
      ? await api(url, 'DELETE')
      : await api(url, 'PUT', { activo: true });

    if (!r.ok) {
      Aviso.mostrar(r.datos?.msg || 'No se pudo cambiar el estado');
      return;
    }

    Aviso.mostrar(usuario.activo ? 'Usuario desactivado' : 'Usuario reactivado');
    await cargarUsuarios(true);
  } catch {
    Aviso.mostrar(ERROR_RED);
  } finally {
    cambiandoEstado = false;
  }
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!esPropietario || guardando || !Globos.validar(REGLAS)) return;

  const datos = {
    nombre: campos.nombre.value.trim(),
    correo: campos.correo.value.trim(),
    esDentista: campos.esDentista.checked
  };
  if (campos.password.value) datos.password = campos.password.value;

  guardando = true;
  btnGuardar.disabled = btnCancelar.disabled = true;
  Aviso.cargando('Guardando usuario…');

  try {
    const r = idEditando
      ? await api('/api/usuarios/' + encodeURIComponent(idEditando), 'PUT', datos)
      : await api('/api/usuarios', 'POST', datos);

    if (!r.ok) {
      Aviso.mostrar(r.datos?.msg || 'No se pudo guardar el usuario');
      return;
    }

    dialogoUsuario.close();
    Aviso.mostrar('Usuario guardado correctamente');
    await cargarUsuarios(true);
  } catch {
    Aviso.mostrar(ERROR_RED);
  } finally {
    guardando = false;
    btnGuardar.disabled = btnCancelar.disabled = false;
  }
});

dialogoUsuario.addEventListener('cancel', (evento) => {
  if (guardando) evento.preventDefault();
});

dialogoUsuario.addEventListener('close', () => {
  idEditando = null;
  form.reset();
  limpiarGlobos();
});

btnNuevo.addEventListener('click', () => abrirFormulario());
btnCancelar.addEventListener('click', () => dialogoUsuario.close());

formFiltro.addEventListener('submit', (evento) => {
  evento.preventDefault();
  cargarUsuarios();
});
formFiltro.elements.activo.addEventListener('change', () => cargarUsuarios());

if (esPropietario) {
  iniciarEncabezado(sesion);
  btnNuevo.hidden = false;
  cargarUsuarios();
}