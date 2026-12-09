const sesion = validarAcceso();
const esPropietario = sesion && sesion.usuario.rol === 'propietario';

const tabla = $('tabla');
const contador = $('contador');
const dialogo = $('dialogoSucursal');
const form = $('formSucursal');
const campos = form.elements;
const btnNuevo = $('btnNuevo');
const btnGuardar = $('btnGuardar');
const btnCancelar = $('btnCancelar');
const COLUMNAS = esPropietario ? 7 : 6;

const COLUMNAS_ESQUELETO = [
  { ancho: 9 },
  { ancho: 13 },
  { ancho: 5 },
  { ancho: 6 },
  { ancho: 2, clase: 'num' },
  { ancho: 3 }
];
if (esPropietario) COLUMNAS_ESQUELETO.push({ circulos: 1 });

let idEditando = null;
let guardando = false;

const hayTexto = (campo) => campo.value.trim() !== '';
const nombreValido = (campo) => tieneLetra(campo.value.trim()) && campo.value.trim().length <= 80;

const REGLA_NOMBRE = {
  campo: campos.nombre,
  valido: nombreValido,
  texto: (campo) => {
    if (!hayTexto(campo)) return 'Escribe el nombre de la sucursal';
    if (!tieneLetra(campo.value)) return 'El nombre debe contener al menos una letra';
    return 'El nombre puede tener hasta 80 caracteres';
  }
};

const REGLAS = [
  REGLA_NOMBRE,
  {
    campo: campos.telefono,
    valido: (campo) => !campo.value || /^\d{10}$/.test(campo.value),
    texto: 'Escribe 10 dígitos'
  },
  {
    campo: campos.direccion,
    valido: (campo) => hayTexto(campo) && campo.value.trim().length <= 200,
    texto: (campo) => hayTexto(campo)
      ? 'La dirección puede tener hasta 200 caracteres'
      : 'Escribe la dirección de la sucursal'
  },
  {
    campo: campos.horaApertura,
    valido: hayTexto,
    texto: 'Elige la hora de apertura'
  },
  {
    campo: campos.horaCierre,
    valido: hayTexto,
    texto: 'Elige la hora de cierre'
  },
  {
    campo: campos.consultorios,
    valido: (campo) => {
      const cantidad = Number(campo.value);
      return Number.isInteger(cantidad) && cantidad >= 1 && cantidad <= 50;
    },
    texto: 'Escribe un número entero de 1 a 50'
  },
  {
    campo: campos.zonaHoraria,
    valido: hayTexto,
    texto: 'Elige una zona horaria'
  }
];

campos.telefono.addEventListener('input', (evento) => {
  const campo = evento.target;
  campo.value = campo.value.replace(/\D/g, '').slice(0, 10);
});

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

function abrirFormulario(sucursal = null) {
  if (!esPropietario || guardando || dialogo.open) return;

  campos.zonaHoraria.querySelector('[data-zona-guardada]')?.remove();
  form.reset();
  limpiarGlobos();
  idEditando = sucursal?._id ?? null;

  if (sucursal) {
    campos.nombre.value = sucursal.nombre;
    campos.direccion.value = sucursal.direccion;
    campos.telefono.value = sucursal.telefono || '';
    campos.horaApertura.value = sucursal.horaApertura;
    campos.horaCierre.value = sucursal.horaCierre;
    campos.consultorios.value = sucursal.consultorios;
    campos.activo.checked = sucursal.activo;

    const zona = sucursal.zonaHoraria || 'America/Mexico_City';
    if (![...campos.zonaHoraria.options].some((opcion) => opcion.value === zona)) {
      const opcion = new Option(zona, zona);
      opcion.dataset.zonaGuardada = '';
      campos.zonaHoraria.add(opcion);
    }
    campos.zonaHoraria.value = zona;
  }

  $('tituloForm').textContent = sucursal ? 'Editar sucursal' : 'Nueva sucursal';
  btnGuardar.textContent = sucursal ? 'Guardar cambios' : 'Crear sucursal';

  dialogo.showModal();
  Globos.enfocar(campos.nombre);
}

function crearFila(sucursal) {
  const fila = document.createElement('tr');
  crearCelda(fila, sucursal.nombre);
  crearCelda(fila, sucursal.direccion);
  crearCelda(fila, sucursal.telefono || '—');
  crearCelda(fila, sucursal.horaApertura + ' – ' + sucursal.horaCierre, 'horario');
  crearCelda(fila, sucursal.consultorios, 'num');
  crearCelda(fila, sucursal.activo ? 'Activa' : 'Inactiva', 'ayuda');

  if (esPropietario) {
    const acciones = document.createElement('div');
    acciones.className = 'acciones';
    acciones.appendChild(
      crearBotonIcono('editar', 'Editar', sucursal.nombre, () => abrirFormulario(sucursal))
    );
    crearCelda(fila, acciones);
  }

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

async function cargarSucursales(silencioso = false) {
  if (!silencioso) {
    Esqueleto.tabla(tabla, 6, COLUMNAS_ESQUELETO);
    Esqueleto.texto(contador);
  }

  try {
    const r = await api('/api/sucursales');
    if (!r.ok) {
      mostrarErrorTabla(r.datos?.msg || 'No se pudieron cargar las sucursales', silencioso);
      return;
    }

    tabla.replaceChildren(...r.datos.map(crearFila));
    const total = r.datos.length;
    contador.textContent = total ? total + (total === 1 ? ' sucursal' : ' sucursales') : '';
    if (!total) filaVacia(tabla, COLUMNAS, 'Todavía no hay sucursales registradas');
  } catch {
    mostrarErrorTabla(ERROR_RED, silencioso);
  }
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!esPropietario || guardando || !Globos.validar(REGLAS)) return;

  const datos = {
    nombre: campos.nombre.value.trim(),
    direccion: campos.direccion.value.trim(),
    telefono: campos.telefono.value.trim(),
    horaApertura: campos.horaApertura.value,
    horaCierre: campos.horaCierre.value,
    consultorios: Number(campos.consultorios.value),
    zonaHoraria: campos.zonaHoraria.value,
    activo: campos.activo.checked
  };

  guardando = true;
  btnGuardar.disabled = btnCancelar.disabled = true;
  Aviso.cargando('Guardando sucursal…');

  try {
    const r = idEditando
      ? await api('/api/sucursales/' + encodeURIComponent(idEditando), 'PUT', datos)
      : await api('/api/sucursales', 'POST', datos);

    if (!r.ok) {
      Aviso.mostrar(r.datos?.msg || 'No se pudo guardar la sucursal');
      return;
    }

    dialogo.close();
    Aviso.mostrar('Sucursal guardada correctamente');
    await cargarSucursales(true);
  } catch {
    Aviso.mostrar(ERROR_RED);
  } finally {
    guardando = false;
    btnGuardar.disabled = btnCancelar.disabled = false;
  }
});

dialogo.addEventListener('cancel', (evento) => {
  if (guardando) evento.preventDefault();
});

dialogo.addEventListener('close', () => {
  idEditando = null;
  limpiarGlobos();
});

btnNuevo.addEventListener('click', () => abrirFormulario());
btnCancelar.addEventListener('click', () => dialogo.close());

if (sesion) {
  iniciarEncabezado(sesion);
  btnNuevo.hidden = !esPropietario;
  $('thAcciones').hidden = !esPropietario;
  cargarSucursales();
}