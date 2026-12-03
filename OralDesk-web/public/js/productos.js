const sesion = validarAcceso();
const esPropietario = sesion && sesion.usuario.rol === 'propietario';

const tabla = document.getElementById('tabla');
const mensaje = document.getElementById('mensaje');
const form = document.getElementById('formProducto');
const formFiltro = document.getElementById('formFiltro');
const seccionForm = document.getElementById('seccionForm');
const mensajeForm = document.getElementById('mensajeForm');
const tituloForm = document.getElementById('tituloForm');
const btnGuardar = document.getElementById('btnGuardar');
const btnCancelar = document.getElementById('btnCancelar');
const btnAnterior = document.getElementById('btnAnterior');
const btnSiguiente = document.getElementById('btnSiguiente');
const infoPagina = document.getElementById('infoPagina');

// Solo el propietario ve el formulario y la columna de acciones
seccionForm.hidden = !esPropietario;
document.getElementById('thAcciones').hidden = !esPropietario;

const CATEGORIAS = {
  material: 'Material', instrumental: 'Instrumental', medicamento: 'Medicamento', desechable: 'Desechable',
  limpieza: 'Limpieza', oficina: 'Oficina', otro: 'Otro'
};
const LIMITE = 20; // productos por página
const dinero = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
let pagina = 1;
let idEditando = null; // null = agregando; con valor = editando ese producto

// El código se escribe en mayúsculas y solo con letras, números y guiones
form.elements.codigo.addEventListener('input', (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
});

// new Option() pone el texto como texto, nunca como HTML
function llenarSelect(select, opciones, primera) {
  select.innerHTML = '';
  if (primera) select.appendChild(new Option(primera, ''));
  for (const o of opciones) select.appendChild(new Option(o.texto, o.valor));
}

async function cargarOpciones() {
  const r = await api('/api/productos/opciones');
  if (!r.ok) {
    avisar(mensaje, r.datos.msg || 'No se pudieron cargar las categorías.', 'error');
    return;
  }
  const categorias = r.datos.categorias.map((c) => ({ valor: c, texto: CATEGORIAS[c] || c }));
  const unidades = r.datos.unidades.map((u) => ({ valor: u, texto: u }));
  llenarSelect(form.elements.categoria, categorias, '— Elige una categoría —');
  llenarSelect(form.elements.unidad, unidades, '— Elige —');
  llenarSelect(formFiltro.elements.categoria, categorias, 'Todas las categorías');
}

function limpiarFormulario() {
  form.reset();
  idEditando = null;
  tituloForm.textContent = 'Nuevo producto';
  btnGuardar.textContent = 'Agregar producto';
  btnCancelar.hidden = true;
  avisar(mensajeForm, '');
}

function editar(p) {
  const f = form.elements;
  idEditando = p._id;
  f.codigo.value = p.codigo;
  f.nombre.value = p.nombre;
  f.categoria.value = p.categoria;
  f.unidad.value = p.unidad;
  f.costo.value = p.costo;
  f.stockMinimo.value = p.stockMinimo;
  f.descripcion.value = p.descripcion || '';

  tituloForm.textContent = 'Editar producto';
  btnGuardar.textContent = 'Guardar cambios';
  btnCancelar.hidden = false;
  avisar(mensajeForm, '');
  // Con el formulario fijo a la derecha no hay que mover la página; en pantallas chicas sí
  asegurarVisible(seccionForm);
  f.nombre.focus();
}

function crearBoton(texto, alHacerClic, clase = 'boton discreto') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = clase;
  b.textContent = texto;
  b.addEventListener('click', alHacerClic);
  return b;
}

// contenido puede ser texto o un elemento (insignia, dos líneas, botones)
function crearCelda(tr, contenido, clase) {
  const td = document.createElement('td');
  if (clase) td.className = clase;
  if (contenido instanceof Node) td.appendChild(contenido);
  else td.textContent = contenido; // texto, nunca HTML
  tr.appendChild(td);
  return td;
}

async function cambiarEstado(p) {
  if (p.activo && !confirm('¿Desactivar ' + p.nombre + '? Ya no se podrán registrar entradas ni salidas, pero se puede reactivar.')) return;
  try {
    const r = p.activo
      ? await api('/api/productos/' + p._id, 'DELETE')
      : await api('/api/productos/' + p._id, 'PUT', { activo: true });
    if (!r.ok) {
      avisar(mensaje, r.datos.msg || 'No se pudo cambiar el estado.', 'error');
      return;
    }
    if (idEditando === p._id) limpiarFormulario();
    await cargarProductos();
    avisar(mensaje, p.activo ? p.nombre + ' quedó desactivado.' : p.nombre + ' quedó reactivado.', 'ok');
  } catch (error) {
    avisar(mensaje, 'No se pudo conectar con el servidor. Intenta de nuevo.', 'error');
  }
}

function crearFila(p) {
  const tr = document.createElement('tr');

  // Nombre arriba, código abajo
  const producto = document.createDocumentFragment();
  const nombre = document.createElement('span');
  nombre.textContent = p.nombre;
  const codigo = document.createElement('span');
  codigo.className = 'sub';
  codigo.textContent = p.codigo;
  producto.append(nombre, codigo);
  crearCelda(tr, producto);

  crearCelda(tr, CATEGORIAS[p.categoria] || p.categoria);
  crearCelda(tr, p.unidad);
  crearCelda(tr, dinero.format(p.costo), 'num');
  crearCelda(tr, p.stockMinimo || '—', 'num');
  crearCelda(tr, conUnidad(p.existenciaTotal, p.unidad), 'num');

  // Solo la excepción lleva insignia; "Activo" es lo normal y va discreto
  if (p.activo) {
    const activo = document.createElement('span');
    activo.className = 'ayuda';
    activo.textContent = 'Activo';
    crearCelda(tr, activo);
  } else {
    crearCelda(tr, crearInsignia('Inactivo', 'neutra'));
  }

  if (esPropietario) {
    const acciones = document.createElement('div');
    acciones.className = 'acciones';
    acciones.appendChild(crearBoton('Editar', () => editar(p)));
    acciones.appendChild(crearBoton(p.activo ? 'Desactivar' : 'Reactivar', () => cambiarEstado(p)));
    crearCelda(tr, acciones);
  }
  return tr;
}

async function cargarProductos() {
  avisar(mensaje, 'Cargando…', 'cargando');
  try {
    const params = new URLSearchParams({ pagina, limite: LIMITE });
    const buscar = formFiltro.elements.buscar.value.trim();
    if (buscar) params.set('buscar', buscar);
    if (formFiltro.elements.categoria.value) params.set('categoria', formFiltro.elements.categoria.value);
    if (formFiltro.elements.activo.value) params.set('activo', formFiltro.elements.activo.value);

    const r = await api('/api/productos?' + params.toString());
    if (!r.ok) {
      avisar(mensaje, r.datos.msg || 'No se pudieron cargar los productos.', 'error');
      return;
    }
    const { datos, total, paginas } = r.datos;
    // Si la página quedó vacía, se regresa a la última que tenga datos
    if (!datos.length && pagina > 1 && paginas > 0) {
      pagina = paginas;
      return cargarProductos();
    }

    tabla.innerHTML = '';
    for (const producto of datos) tabla.appendChild(crearFila(producto));
    avisar(mensaje, total ? '' : 'No hay productos que coincidan.');
    document.getElementById('contador').textContent = total ? total + (total === 1 ? ' producto' : ' productos') : '';
    document.getElementById('paginacion').hidden = paginas <= 1;
    infoPagina.textContent = 'Página ' + pagina + ' de ' + paginas;
    btnAnterior.disabled = pagina <= 1;
    btnSiguiente.disabled = pagina >= paginas;
  } catch (error) {
    avisar(mensaje, 'No se pudo conectar con el servidor. Intenta de nuevo.', 'error');
  }
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const f = form.elements;
  const datos = {
    codigo: f.codigo.value.trim(),
    nombre: f.nombre.value.trim(),
    categoria: f.categoria.value,
    unidad: f.unidad.value,
    costo: Number(f.costo.value),
    stockMinimo: Number(f.stockMinimo.value),
    descripcion: f.descripcion.value.trim() // vacío = sin descripción
  };

  btnGuardar.disabled = true; // evita doble clic y productos duplicados
  try {
    const r = idEditando
      ? await api('/api/productos/' + idEditando, 'PUT', datos)
      : await api('/api/productos', 'POST', datos);
    if (!r.ok) {
      avisar(mensajeForm, r.datos.msg || 'No se pudo guardar.', 'error');
      return;
    }
    const editando = idEditando;
    limpiarFormulario();
    avisar(mensajeForm, (editando ? 'Cambios guardados: ' : 'Producto agregado: ') + r.datos.nombre + '.', 'ok');
    cargarProductos(); // la lista se actualiza sin retrasar la confirmación
  } catch (error) {
    avisar(mensajeForm, 'No se pudo conectar con el servidor. Intenta de nuevo.', 'error');
  } finally {
    btnGuardar.disabled = false;
  }
});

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
btnCancelar.addEventListener('click', limpiarFormulario);

async function iniciar() {
  try {
    await cargarOpciones();
  } catch (error) {
    avisar(mensaje, 'No se pudo conectar con el servidor. Intenta de nuevo.', 'error');
  }
  cargarProductos();
}

if (sesion) iniciar();
