const sesion = validarAcceso();
const esPropietario = sesion && sesion.usuario.rol === 'propietario';

const tabla = $('tabla');
const form = $('formProducto');
const campos = form.elements;
const formFiltro = $('formFiltro');
const tituloForm = $('tituloForm');
const btnNuevo = $('btnNuevo');
const btnGuardar = $('btnGuardar');
const btnCancelar = $('btnCancelar');
const btnAnterior = $('btnAnterior');
const btnSiguiente = $('btnSiguiente');
const dialogoProducto = $('dialogoProducto');

// Solo el propietario ve el botón de agregar y la columna de acciones
btnNuevo.hidden = !esPropietario;
$('thAcciones').hidden = !esPropietario;

const COLUMNAS = esPropietario ? 9 : 8;
const MAX_NOMBRE = 30;
let pagina = 1;
let idEditando = null; // null = agregando; con valor = editando ese producto

// ---------- Esqueleto de carga: 6 filas fantasma mientras llegan los datos ----------

const FILAS_ESQUELETO = 6;
const COLUMNAS_ESQUELETO = [
  { ancho: 9, lineas: 2 },       // Producto: nombre y código
  { ancho: 11 },                 // Descripción
  { ancho: 5.5 },                // Categoría
  { ancho: 3.5 },                // Unidad
  { ancho: 3.5, clase: 'num' },  // Costo
  { ancho: 1.5, clase: 'num' },  // Mínimo
  { ancho: 4.5, clase: 'num' },  // Existencia total
  { ancho: 3 }                   // Estado
];
if (esPropietario) COLUMNAS_ESQUELETO.push({ circulos: 2 }); // Acciones

const contador = $('contador');
function mostrarEsqueleto() {
  Esqueleto.tabla(tabla, FILAS_ESQUELETO, COLUMNAS_ESQUELETO);
  Esqueleto.texto(contador);   // el contador también espera su dato
}

// Si la carga falla, las filas y el contador fantasma no se quedan para siempre
function mostrarErrorTabla() {
  tabla.replaceChildren();
  contador.textContent = '';
  filaVacia(tabla, COLUMNAS, 'No se pudieron cargar los productos');
}

mostrarEsqueleto(); // desde el primer momento, antes de pedir nada al servidor

// El código se escribe en mayúsculas y solo con letras, números y guiones
campos.codigo.addEventListener('input', (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
});

// Costo y mínimo arrancan en 0: al entrar al campo el 0 se quita
vaciarCeroAlEnfocar(campos.costo, campos.stockMinimo);

// ---------- Validación con globos (ui.js) ----------


const nombreValido = (c) => {
  const valor = c.value.trim();
  return valor !== '' &&
    tieneLetra(valor) &&
    valor.length <= MAX_NOMBRE;
};

const hayValor = (c) => c.value.trim() !== '';
const codigoValido = (c) => /^[A-Z0-9-]{2,20}$/.test(c.value.trim());
const costoValido = (c) => c.value !== '' && Number(c.value) >= 0 && Number(c.value) <= 1000000;
const minimoValido = (c) => c.value !== '' && Number.isInteger(Number(c.value)) && Number(c.value) >= 0 && Number(c.value) <= 100000;

const TEXTO_CODIGO = 'El código lleva de 2 a 20 letras, números o guiones';
const TEXTO_COSTO = 'Escribe un costo de 0 en adelante';
const TEXTO_MINIMO = 'Escribe un número entero de 0 a 100,000';

const textoNombre = (c) => {
  const valor = c.value.trim();

  if (valor === '') return 'Escribe el nombre del producto';
  if (!tieneLetra(valor)) return 'El nombre debe contener al menos una letra';
  return 'El nombre puede tener hasta ' + MAX_NOMBRE + ' caracteres';
};

// Se revisan en el orden en que aparecen los campos
const REGLAS = [
  { campo: campos.codigo, valido: codigoValido, texto: TEXTO_CODIGO },
  { campo: campos.nombre, valido: nombreValido, texto: textoNombre },
  { campo: campos.categoria, valido: hayValor, texto: 'Elige una categoría' },
  { campo: campos.unidad, valido: hayValor, texto: 'Elige una unidad' },
  { campo: campos.costo, valido: costoValido, texto: TEXTO_COSTO },
  { campo: campos.stockMinimo, valido: minimoValido, texto: TEXTO_MINIMO }
];

for (const regla of REGLAS) Globos.vincular(regla.campo, { valido: regla.valido, texto: regla.texto });

// Validar el nombre mientras se escribe
campos.nombre.addEventListener('input', () => {
  if (hayValor(campos.nombre)) {
    Globos.validar(REGLAS.filter(r => r.campo === campos.nombre));
  } else {
    Globos.ocultar(campos.nombre);
  }
});

function ocultarGlobos() {
  for (const regla of REGLAS) Globos.ocultar(regla.campo);
}

// ---------- Catálogos ----------
async function cargarOpciones() {
  try {
    const r = await api('/api/productos/opciones');
    if (!r.ok) {
      Aviso.mostrar(r.datos.msg || 'No se pudieron cargar las categorías');
      return;
    }
    const categorias = r.datos.categorias.map((c) => ({ valor: c, texto: CATEGORIAS[c] || c }));
    const unidades = r.datos.unidades.map((u) => ({ valor: u, texto: u }));
    llenarSelect(campos.categoria, categorias, '— Elige una categoría —');
    llenarSelect(campos.unidad, unidades, '— Elige una unidad —');
    llenarSelect(formFiltro.elements.categoria, categorias, 'Todas las categorías');
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
  }
}

// ---------- Diálogo de agregar / editar ----------

// Sin argumento abre el formulario vacío (agregar); con un producto lo abre con sus datos (editar)
function abrirFormulario(p = null) {
  form.reset();
  ocultarGlobos();
  idEditando = p ? p._id : null;

  if (p) {
    campos.codigo.value = p.codigo;
    campos.nombre.value = p.nombre;
    campos.categoria.value = p.categoria;
    campos.unidad.value = p.unidad;
    campos.costo.value = p.costo;
    campos.stockMinimo.value = p.stockMinimo;
    campos.descripcion.value = p.descripcion || '';
  }

  tituloForm.textContent = p ? 'Editar producto' : 'Nuevo producto';
  btnGuardar.textContent = p ? 'Guardar cambios' : 'Agregar producto';
  btnCancelar.textContent = p ? 'Cancelar edición' : 'Cancelar inserción';

  dialogoProducto.showModal();
  if (p) Globos.enfocar(campos.nombre); // al agregar, el foco queda en el código
}

// Se cierre como se cierre (cancelar, Esc o guardado), se limpia el estado
dialogoProducto.addEventListener('close', () => {
  idEditando = null;
  ocultarGlobos();
});

btnNuevo.addEventListener('click', () => abrirFormulario());
btnCancelar.addEventListener('click', () => dialogoProducto.close());

// ---------- Confirmación (un diálogo) ----------
async function cambiarEstado(p) {
  if (p.activo) {
    const aceptado = await confirmar('Ya no se podrán registrar entradas ni salidas de ' + p.nombre + ', pero se puede reactivar cuando quieras.');
    if (!aceptado) return;
  }
  try {
    const r = p.activo
      ? await api('/api/productos/' + p._id, 'DELETE')
      : await api('/api/productos/' + p._id, 'PUT', { activo: true });
    if (!r.ok) {
      Aviso.mostrar(r.datos.msg || 'No se pudo cambiar el estado');
      return;
    }
    Aviso.mostrar(p.activo ? p.nombre + ' quedó desactivado' : p.nombre + ' quedó reactivado');
    cargarProductos(true);
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
  }
}

// ---------- Lista ----------

// Descripción recortada a 2 líneas; el texto completo se ve al pasar el mouse
function celdaDescripcion(texto) {
  const span = document.createElement('span');
  if (texto) {
    span.className = 'desc-celda';

    if (texto.length > 70) {
      span.textContent = texto.slice(0, 70) + '...';
      span.dataset.tip = texto;
    } else {
      span.textContent = texto;
    }

  } else {
    span.className = 'ayuda';
    span.textContent = '—';
  }

  return span;
}

function crearFila(p) {
  const tr = document.createElement('tr');

  crearCelda(tr, dosLineas(p.nombre, p.codigo));
  crearCelda(tr, celdaDescripcion(p.descripcion));
  crearCelda(tr, CATEGORIAS[p.categoria] || p.categoria);
  crearCelda(tr, p.unidad);
  crearCelda(tr, dinero.format(p.costo), 'num');
  crearCelda(tr, p.stockMinimo || '—', 'num');
  crearCelda(tr, conUnidad(p.existenciaTotal, p.unidad), 'num');

  // Activo e Inactivo se muestran igual: solo el texto
  const estado = document.createElement('span');
  estado.className = 'ayuda';
  estado.textContent = p.activo ? 'Activo' : 'Inactivo';
  crearCelda(tr, estado);

  if (esPropietario) {
    const acciones = document.createElement('div');
    acciones.className = 'acciones';
    acciones.appendChild(crearBotonIcono('editar', 'Editar', p.nombre, () => abrirFormulario(p)));
    acciones.appendChild(p.activo
      ? crearBotonIcono('desactivar', 'Desactivar', p.nombre, () => cambiarEstado(p))
      : crearBotonIcono('reactivar', 'Reactivar', p.nombre, () => cambiarEstado(p)));
    crearCelda(tr, acciones);
  }
  return tr;
}

// silencioso = true: refresca la lista sin mostrar las filas fantasma (por ejemplo, tras guardar)
async function cargarProductos(silencioso = false) {
  if (!silencioso) mostrarEsqueleto();
  try {
    const params = new URLSearchParams({ pagina, limite: LIMITE });
    const buscar = formFiltro.elements.buscar.value.trim();
    if (buscar) params.set('buscar', buscar);
    if (formFiltro.elements.categoria.value) params.set('categoria', formFiltro.elements.categoria.value);
    if (formFiltro.elements.activo.value) params.set('activo', formFiltro.elements.activo.value);

    const r = await api('/api/productos?' + params.toString());
    if (!r.ok) {
      Aviso.mostrar(r.datos.msg || 'No se pudieron cargar los productos');
      if (!silencioso) mostrarErrorTabla();
      return;
    }
    const { datos, total, paginas } = r.datos;
    // Si la página quedó vacía, se regresa a la última que tenga datos
    if (!datos.length && pagina > 1 && paginas > 0) {
      pagina = paginas;
      return cargarProductos(silencioso);
    }

    tabla.replaceChildren();   // aquí desaparecen las filas fantasma
    for (const producto of datos) tabla.appendChild(crearFila(producto));
    if (!total) filaVacia(tabla, COLUMNAS, 'No hay productos que coincidan');
    pintarPaginacion('', pagina, paginas, total, total === 1 ? 'producto' : 'productos');
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
    if (!silencioso) mostrarErrorTabla();
  }
}

// ---------- Eventos ----------

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!Globos.validar(REGLAS)) return;

  const datos = {
    codigo: campos.codigo.value.trim(),
    nombre: campos.nombre.value.trim(),
    categoria: campos.categoria.value,
    unidad: campos.unidad.value,
    costo: Number(campos.costo.value),
    stockMinimo: Number(campos.stockMinimo.value),
    descripcion: campos.descripcion.value.trim() // vacío = sin descripción
  };

  const editando = idEditando;
  btnGuardar.disabled = true; // evita doble clic y productos duplicados
  Aviso.cargando('Guardando…');
  try {
    const r = editando
      ? await api('/api/productos/' + editando, 'PUT', datos)
      : await api('/api/productos', 'POST', datos);
    if (!r.ok) {
      Aviso.mostrar(r.datos.msg || 'No se pudo guardar'); // el diálogo sigue abierto para corregir
      return;
    }
    dialogoProducto.close();
    Aviso.mostrar((editando ? 'Cambios guardados: ' : 'Producto agregado: ') + r.datos.nombre);
    cargarProductos(true); // la lista se actualiza sin parpadear
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
  } finally {
    btnGuardar.disabled = false;
  }
});

// Buscar: con Enter o con la lupa
formFiltro.addEventListener('submit', (evento) => {
  evento.preventDefault();
  pagina = 1;
  cargarProductos();
});
for (const nombre of ['categoria', 'activo']) {
  formFiltro.elements[nombre].addEventListener('change', () => {
    pagina = 1;
    cargarProductos();
  });
}

btnAnterior.addEventListener('click', () => { if (pagina > 1) { pagina--; cargarProductos(); } });
btnSiguiente.addEventListener('click', () => { pagina++; cargarProductos(); });

async function iniciar() {
  await cargarOpciones();
  cargarProductos();
}

if (sesion) {
  iniciarEncabezado(sesion);
  iniciar();
}