const sesion = validarAcceso();
const esPropietario = sesion && sesion.usuario.rol === 'propietario';

const tabla = document.getElementById('tabla');
const mensaje = document.getElementById('mensaje');
const form = document.getElementById('formProducto');
const formFiltro = document.getElementById('formFiltro');
const mensajeForm = document.getElementById('mensajeForm');
const tituloForm = document.getElementById('tituloForm');
const btnGuardar = document.getElementById('btnGuardar');
const btnCancelar = document.getElementById('btnCancelar');
const btnAnterior = document.getElementById('btnAnterior');
const btnSiguiente = document.getElementById('btnSiguiente');
const infoPagina = document.getElementById('infoPagina');

// Solo el propietario ve el formulario y la columna de acciones
document.getElementById('seccionForm').hidden = !esPropietario;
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
    mensaje.textContent = r.datos.msg || 'No se pudieron cargar las categorías.';
    return;
  }
  const categorias = r.datos.categorias.map((c) => ({ valor: c, texto: CATEGORIAS[c] || c }));
  const unidades = r.datos.unidades.map((u) => ({ valor: u, texto: u }));
  llenarSelect(form.elements.categoria, categorias, '— Elige una categoría —');
  llenarSelect(form.elements.unidad, unidades, '— Elige una unidad —');
  llenarSelect(formFiltro.elements.categoria, categorias, 'Todas las categorías');
}

function limpiarFormulario() {
  form.reset();
  idEditando = null;
  form.elements.codigo.readOnly = false;
  tituloForm.textContent = 'Nuevo producto';
  btnGuardar.textContent = 'Agregar producto';
  btnCancelar.hidden = true;
  mensajeForm.textContent = '';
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
  mensajeForm.textContent = '';
  form.scrollIntoView();
}

function crearBoton(texto, alHacerClic) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = texto;
  b.addEventListener('click', alHacerClic);
  return b;
}

async function cambiarEstado(p) {
  mensaje.textContent = '';
  if (p.activo && !confirm('¿Desactivar ' + p.nombre + '? Ya no se podrán registrar entradas ni salidas, pero se puede reactivar.')) return;
  try {
    const r = p.activo
      ? await api('/api/productos/' + p._id, 'DELETE')
      : await api('/api/productos/' + p._id, 'PUT', { activo: true });
    if (!r.ok) {
      mensaje.textContent = r.datos.msg || 'No se pudo cambiar el estado.';
      return;
    }
    if (idEditando === p._id) limpiarFormulario();
    await cargarProductos();
    mensaje.textContent = p.activo ? 'Producto desactivado.' : 'Producto reactivado.';
  } catch (error) {
    mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

function crearFila(p) {
  const tr = document.createElement('tr');
  const valores = [
    p.codigo,
    p.nombre,
    CATEGORIAS[p.categoria] || p.categoria,
    p.unidad,
    dinero.format(p.costo),
    p.stockMinimo || '—',
    p.existenciaTotal,
    p.activo ? 'Activo' : 'Inactivo'
  ];
  for (const valor of valores) {
    const td = document.createElement('td');
    td.textContent = valor; // texto, nunca HTML
    tr.appendChild(td);
  }
  if (esPropietario) {
    const td = document.createElement('td');
    td.appendChild(crearBoton('Editar', () => editar(p)));
    td.appendChild(crearBoton(p.activo ? 'Desactivar' : 'Reactivar', () => cambiarEstado(p)));
    tr.appendChild(td);
  }
  return tr;
}

async function cargarProductos() {
  mensaje.textContent = 'Cargando...';
  try {
    const params = new URLSearchParams({ pagina, limite: LIMITE });
    const buscar = formFiltro.elements.buscar.value.trim();
    if (buscar) params.set('buscar', buscar);
    if (formFiltro.elements.categoria.value) params.set('categoria', formFiltro.elements.categoria.value);
    if (formFiltro.elements.activo.value) params.set('activo', formFiltro.elements.activo.value);

    const r = await api('/api/productos?' + params.toString());
    if (!r.ok) {
      mensaje.textContent = r.datos.msg || 'No se pudieron cargar los productos.';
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
    mensaje.textContent = total ? '' : 'No hay productos que coincidan.';
    infoPagina.textContent = total ? 'Página ' + pagina + ' de ' + paginas + ' (' + total + ' productos)' : '';
    btnAnterior.disabled = pagina <= 1;
    btnSiguiente.disabled = pagina >= paginas;
  } catch (error) {
    mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  mensajeForm.textContent = '';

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
      mensajeForm.textContent = r.datos.msg || 'No se pudo guardar.';
      return;
    }
    limpiarFormulario();
    mensajeForm.textContent = 'Producto guardado correctamente.';
    await cargarProductos();
  } catch (error) {
    mensajeForm.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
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
    mensaje.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
  cargarProductos();
}

if (sesion) iniciar();
