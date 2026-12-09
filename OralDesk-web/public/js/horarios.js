const sesion = validarAcceso();
const esPropietario = sesion?.usuario.rol === 'propietario';
const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

const dentista = $('selDentista');
const sucursal = $('selSucursal');
const campos = $('camposHorario');
const dias = $('dias');
const lista = $('lista');
const guardar = $('btnGuardar');
const ayuda = $('ayudaHorario');
const citasFuera = $('citasFuera');

let dentistas = [];
let sucursales = [];
let asignados = [];
let franjas = [];
let puedeEditar = false;
let ocupado = false;

function pintarCatalogos() {
  llenarSelect(dentista, dentistas.map((d) => ({ texto: d.nombre, valor: d._id })),
    dentistas.length ? undefined : 'Sin dentistas disponibles');
  llenarSelect(sucursal, sucursales.map((s) => ({ texto: s.nombre, valor: s._id })),
    sucursales.length ? undefined : 'Sin sucursales disponibles');
}

function sucursalElegida() {
  return sucursales.find((s) => s._id === sucursal.value);
}

function nombre(entidad, alternativa, baja) {
  if (!entidad) return alternativa;
  return entidad.nombre + (entidad.activo === false ? ' (' + baja + ')' : '');
}

function agrupar(franjasHorario) {
  return DIAS.map((_, i) => franjasHorario.filter((f) => f.dia === i + 1));
}

function controlHora(franja, clave, etiqueta) {
  const campo = document.createElement('div');
  campo.className = 'campo';

  const input = document.createElement('input');
  input.className = 'entrada';
  input.type = 'time';
  input.step = 900;
  input.value = franja[clave];
  input.disabled = !puedeEditar;
  input.setAttribute('aria-label', etiqueta);
  input.addEventListener('input', () => {
    franja[clave] = input.value;
    Globos.ocultar(input);
  });

  campo.append(input);
  return campo;
}

function pintarSemana(franjaNueva) {
  dias.replaceChildren();

  agrupar(franjas).forEach((delDia, i) => {
    const dia = i + 1;
    const fila = dias.insertRow();

    const titulo = document.createElement('th');
    titulo.scope = 'row';
    titulo.textContent = DIAS[i];
    fila.append(titulo);

    const celda = fila.insertCell();
    const acciones = fila.insertCell();
    

    if (puedeEditar) {
      const agregar = crearBoton('Agregar franja', () => {
        const s = sucursalElegida();
        const nueva = {
          dia,
          desde: s?.horaApertura || '09:00',
          hasta: s?.horaCierre || '18:00'
        };
        franjas.push(nueva);
        pintarSemana(nueva);
      }, 'boton secundario mini agregar-franja');

      agregar.setAttribute('aria-label', 'Agregar franja de ' + DIAS[i]);
      acciones.append(agregar);
    }

    if (!delDia.length) {
      celda.textContent = 'Sin franjas asignadas';
      return;
    }

    for (const franja of delDia) {
      const bloque = document.createElement('div');
      bloque.className = 'franja';

      const desde = controlHora(franja, 'desde', DIAS[i] + ' desde');
      const hasta = controlHora(franja, 'hasta', DIAS[i] + ' hasta');
      bloque.append(desde, 'a', hasta);

      if (puedeEditar) {
        bloque.append(crearBotonIcono('cancelar', 'Quitar franja', DIAS[i], () => {
          franjas = franjas.filter((f) => f !== franja);
          pintarSemana();
          dias.rows[i].querySelector('.agregar-franja').focus();
        }));
      }

      celda.append(bloque);
      if (franja === franjaNueva) desde.firstElementChild.focus();
    }
  });
}

function cargarEnEditor(horario) {
  const asignado = horario || asignados.find((h) =>
    h.dentista?._id === dentista.value && h.sucursal?._id === sucursal.value
  );
  const s = sucursalElegida();
  const parejaDisponible = dentistas.some((d) => d._id === dentista.value) && Boolean(s);

  franjas = (asignado?.franjas || []).map((f) => ({ ...f }));
  puedeEditar = esPropietario && parejaDisponible;
  guardar.hidden = !puedeEditar;
  $('tituloEditor').textContent = puedeEditar ? 'Asignar horario' : 'Consultar horario';

  if (!parejaDisponible && !asignado) {
    ayuda.textContent = 'Se necesita un dentista y una sucursal disponibles para consultar el horario.';
    dias.replaceChildren();
    filaVacia(dias, 2, 'Sin horarios para mostrar.');
    return;
  }

  const horarioSucursal = s ? 'Horario de la sucursal: ' + s.horaApertura + ' a ' + s.horaCierre + '. ' : '';
  ayuda.textContent = horarioSucursal + (asignado
    ? 'Este dentista tiene un horario asignado en esta sucursal.'
    : 'Sin un horario asignado, las citas usan el horario de la sucursal.');

  pintarSemana();
}

function abrirHorario(horario) {
  pintarCatalogos();

  const { dentista: d, sucursal: s } = horario;
  const dentistaDisponible = dentistas.some((item) => item._id === d?._id);
  const sucursalDisponible = sucursales.some((item) => item._id === s?._id);

  if (!dentistaDisponible) {
    dentista.add(new Option(nombre(d, 'Dentista eliminado', 'desactivado'), ''));
    dentista.selectedIndex = dentista.options.length - 1;
  } else {
    dentista.value = d._id;
  }

  if (!sucursalDisponible) {
    sucursal.add(new Option(nombre(s, 'Sucursal eliminada', 'desactivada'), ''));
    sucursal.selectedIndex = sucursal.options.length - 1;
  } else {
    sucursal.value = s._id;
  }

  citasFuera.hidden = true;
  cargarEnEditor(horario);
  desplazarA($('editor'));
}

function pintarLista() {
  lista.replaceChildren();
  const total = asignados.length;
  $('contadorHorarios').textContent = total ? total + (total === 1 ? ' horario' : ' horarios') : '';
  if (!total) filaVacia(lista, 4, 'Todavía no hay horarios asignados.');

  for (const horario of asignados) {
    const fila = lista.insertRow();
    const persona = nombre(horario.dentista, 'Dentista eliminado', 'desactivado');
    const lugar = nombre(horario.sucursal, 'Sucursal eliminada', 'desactivada');
    crearCelda(fila, persona);
    crearCelda(fila, lugar);

    const atencion = agrupar(horario.franjas || []).flatMap((grupo, i) =>
      grupo.length ? [DIAS[i] + ' ' + grupo.map((f) => f.desde + '–' + f.hasta).join(', ')] : []
    );
    crearCelda(fila, atencion.join(' · ') || 'Sin franjas asignadas');

    const acciones = document.createElement('div');
    acciones.className = 'acciones-horario';
    const editable = esPropietario &&
      dentistas.some((d) => d._id === horario.dentista?._id) &&
      sucursales.some((s) => s._id === horario.sucursal?._id);

    acciones.append(editable
      ? crearBotonIcono('editar', 'Editar horario', persona, () => abrirHorario(horario))
      : crearBoton('Ver', () => abrirHorario(horario)));

    if (esPropietario) {
      acciones.append(crearBotonIcono('cancelar', 'Quitar horario', persona, () => quitarHorario(horario)));
    }

    crearCelda(fila, acciones);
  }
}

async function recargar() {
  const r = await api('/api/horarios');
  if (!r.ok || !Array.isArray(r.datos)) {
    throw new Error(r.datos?.msg || 'No se pudieron cargar los horarios.');
  }

  asignados = r.datos;
  pintarLista();
  cargarEnEditor();
}

function bloquear(estado) {
  ocupado = estado;
  campos.disabled = estado;
  for (const boton of lista.querySelectorAll('button')) boton.disabled = estado;
}

async function actualizar(metodo, ruta, datos, exito) {
  if (ocupado || !esPropietario) return;
  bloquear(true);

  try {
    const r = await api(ruta, metodo, datos);
    if (!r.ok) {
      Aviso.mostrar(r.datos?.msg || 'No se pudo completar el cambio de horario.');
      return;
    }

    Aviso.mostrar(exito);
    const fuera = Number(r.datos?.citasFueraDeHorario) || 0;
    citasFuera.hidden = !fuera;
    citasFuera.textContent = fuera
      ? fuera + (fuera === 1 ? ' cita futura quedó fuera del nuevo horario. Reprográmala en Citas.'
        : ' citas futuras quedaron fuera del nuevo horario. Reprográmalas en Citas.')
      : '';

    try {
      await recargar();
    } catch {
      Aviso.mostrar(exito + ' No se pudo actualizar la lista. Recarga la página para ver los cambios.');
    }
  } catch {
    Aviso.mostrar(ERROR_RED);
  } finally {
    bloquear(false);
  }
}

async function quitarHorario(horario) {
  if (ocupado || !esPropietario) return;

  const aceptado = await confirmar(
    'Al quitar este horario, el dentista se agendará con el horario de la sucursal.',
    { titulo: 'Quitar horario', aceptar: 'Quitar horario' }
  );
  if (!aceptado) return;

  await actualizar('DELETE', '/api/horarios/' + encodeURIComponent(horario._id), undefined, 'Horario quitado.');
}

$('formHorario').addEventListener('submit', (evento) => {
  evento.preventDefault();
  if (!puedeEditar || ocupado) return;
  const reglas = [];

  agrupar(franjas).forEach((grupo, i) => {
    const controles = dias.rows[i].querySelectorAll('input');

    grupo.forEach((f, j) => {
      const desde = controles[j * 2];
      const hasta = controles[j * 2 + 1];

      reglas.push(
        { campo: desde, valido: () => Boolean(f.desde), texto: 'Indica la hora de inicio.' },
        { campo: hasta, valido: () => Boolean(f.hasta), texto: 'Indica la hora de término.' },
        { campo: hasta, valido: () => f.hasta > f.desde, texto: 'El término debe ser posterior al inicio.' },
        {
          campo: desde,
          valido: () => !grupo.slice(0, j).some((otra) => f.desde < otra.hasta && f.hasta > otra.desde),
          texto: 'Esta franja se cruza con otra del mismo día.'
        }
      );
    });
  });

  if (!Globos.validar(reglas)) return;

  actualizar('PUT', '/api/horarios', {
    dentistaId: dentista.value,
    sucursalId: sucursal.value,
    franjas
  }, 'Horario guardado.');
});

for (const select of [dentista, sucursal]) {
  select.addEventListener('change', () => {
    citasFuera.hidden = true;
    cargarEnEditor();
  });
}

async function iniciar() {
  iniciarEncabezado(sesion);
  Esqueleto.tabla(dias, 7, [{ ancho: 6 }, { ancho: 16 }, { ancho: 5, grupo: 1 }]);
  Esqueleto.tabla(lista, 5, [{ ancho: 9 }, { ancho: 8 }, { ancho: 14 }, { circulos: 2 }]);

  try {
    const r = await api('/api/citas/catalogos');
    if (!r.ok) {
      throw new Error(r.datos?.msg || 'No se pudieron cargar los dentistas y sucursales.');
    }

    dentistas = r.datos.dentistas || [];
    sucursales = r.datos.sucursales || [];
    pintarCatalogos();
    await recargar();
    campos.disabled = false;
  } catch (error) {
    const texto = error instanceof TypeError ? ERROR_RED : error.message;
    ayuda.textContent = texto;
    $('contadorHorarios').textContent = '';
    dias.replaceChildren();
    lista.replaceChildren();
    filaVacia(dias, 2, 'El editor no está disponible.');
    filaVacia(lista, 4, 'No se pudieron cargar los horarios.');
    Aviso.mostrar(texto);
  }
}

if (sesion) iniciar();