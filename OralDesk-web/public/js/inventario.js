const sesion = validarAcceso();
const esPropietario = sesion && sesion.usuario.rol === 'propietario';

const TIPOS = { entrada: 'Entrada', salida: 'Salida', traspaso: 'Traspaso', ajuste: 'Ajuste' };
const MOTIVOS = {
  entrada: { compra: 'Compra', donacion: 'Donación', devolucion: 'Devolución', inventario_inicial: 'Inventario inicial' },
  salida: { uso_consulta: 'Uso en consulta', caducado: 'Caducado', danado: 'Dañado', perdida: 'Pérdida', otro: 'Otro' },
  traspaso: { traspaso: 'Traspaso' },
  ajuste: { conteo_fisico: 'Conteo físico' }
};
const CATEGORIAS = {
  material: 'Material', instrumental: 'Instrumental', medicamento: 'Medicamento', desechable: 'Desechable',
  limpieza: 'Limpieza', oficina: 'Oficina', otro: 'Otro'
};
const BOTON_TIPO = {
  entrada: 'Registrar entrada', salida: 'Registrar salida',
  traspaso: 'Registrar traspaso', ajuste: 'Guardar ajuste'
};
const RUTA_TIPO = { entrada: 'entradas', salida: 'salidas', traspaso: 'traspasos', ajuste: 'ajustes' };
const LIMITE = 20;
const dinero = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const $ = (id) => document.getElementById(id);

// Formulario de movimiento
const form = $('formMovimiento');
const mensajeForm = $('mensajeForm');
const buscarProducto = $('buscarProducto');
const existenciaActual = $('existenciaActual');
const btnRegistrar = $('btnRegistrar');
// Configurar existencia
const seccionConfig = $('seccionConfig');
const formConfig = $('formConfig');
const mensajeConfig = $('mensajeConfig');
// Existencias
const formFiltroEx = $('formFiltroExistencias');
const tablaExistencias = $('tablaExistencias');
const mensajeExistencias = $('mensajeExistencias');
// Movimientos
const formFiltroMov = $('formFiltroMovimientos');
const tablaMovimientos = $('tablaMovimientos');
const mensajeMovimientos = $('mensajeMovimientos');

let paginaEx = 1;
let paginaMov = 1;
let productoHistorial = null; // { _id, nombre } cuando el historial se filtra por un producto
let existenciaConfig = null;  // existencia que se está configurando
let productosEncontrados = []; // resultados de la búsqueda (para saber la unidad)

// El ajuste solo lo puede hacer el propietario
if (!esPropietario) form.elements.tipo.querySelector('option[value="ajuste"]').remove();

const hoy = () => new Date().toLocaleDateString('en-CA'); // AAAA-MM-DD

// Las citas guardan el instante exacto (UTC); se muestra la hora en la zona de la sucursal
function horaLocal(iso, zona) {
  try {
    return new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zona || 'America/Mexico_City' });
  } catch (e) {
    return '';
  }
}

function fechaHora(iso) {
  return new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
}

// new Option() pone el texto como texto, nunca como HTML
function llenarSelect(select, opciones, primera) {
  const anterior = select.value;
  select.innerHTML = '';
  if (primera) select.appendChild(new Option(primera, ''));
  for (const o of opciones) select.appendChild(new Option(o.texto, o.valor));
  if ([...select.options].some((o) => o.value === anterior)) select.value = anterior;
}

function crearBoton(texto, alHacerClic) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = texto;
  b.addEventListener('click', alHacerClic);
  return b;
}

function crearCelda(tr, valor) {
  const td = document.createElement('td');
  td.textContent = valor; // texto, nunca HTML
  tr.appendChild(td);
  return td;
}

function pintarPaginacion(prefijo, pagina, paginas, total, nombre) {
  $('infoPagina' + prefijo).textContent = total ? 'Página ' + pagina + ' de ' + paginas + ' (' + total + ' ' + nombre + ')' : '';
  $('btnAnterior' + prefijo).disabled = pagina <= 1;
  $('btnSiguiente' + prefijo).disabled = pagina >= paginas;
}

// ---------- Catálogos para los selects ----------

async function cargarSucursales() {
  const r = await api('/api/sucursales?activo=true');
  if (!r.ok) {
    mensajeForm.textContent = r.datos.msg || 'No se pudieron cargar las sucursales.';
    return;
  }
  const opciones = r.datos.map((s) => ({ valor: s._id, texto: s.nombre }));
  llenarSelect(form.elements.sucursalId, opciones, '— Elige una sucursal —');
  llenarSelect(form.elements.sucursalDestinoId, opciones, '— Elige la sucursal de destino —');
  llenarSelect(formFiltroEx.elements.sucursalId, opciones, 'Todas las sucursales');
  llenarSelect(formFiltroMov.elements.sucursalId, opciones, 'Todas las sucursales');
  if (opciones.length === 1) form.elements.sucursalId.value = opciones[0].valor;
}

async function cargarCategorias() {
  const r = await api('/api/productos/opciones');
  if (!r.ok) return;
  llenarSelect(formFiltroEx.elements.categoria,
    r.datos.categorias.map((c) => ({ valor: c, texto: CATEGORIAS[c] || c })), 'Todas las categorías');
}

// Busca productos activos para el select (máximo 50)
async function buscarProductos(seleccionado) {
  const params = new URLSearchParams({ activo: 'true', limite: 50 });
  const texto = buscarProducto.value.trim();
  if (texto) params.set('buscar', texto);
  try {
    const r = await api('/api/productos?' + params.toString());
    if (!r.ok) {
      mensajeForm.textContent = r.datos.msg || 'No se pudieron buscar los productos.';
      return;
    }
    productosEncontrados = r.datos.datos;
    if (seleccionado && !productosEncontrados.some((p) => p._id === seleccionado._id)) productosEncontrados.unshift(seleccionado);
    const opciones = productosEncontrados.map((p) => ({ valor: p._id, texto: p.codigo + ' — ' + p.nombre + ' (' + p.unidad + ')' }));
    llenarSelect(form.elements.productoId, opciones, opciones.length ? '— Elige un producto —' : '— Sin resultados —');
    if (seleccionado) form.elements.productoId.value = seleccionado._id;
    else if (opciones.length === 1) form.elements.productoId.value = opciones[0].valor;
    mostrarExistenciaActual();
  } catch (error) {
    mensajeForm.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

// ---------- Formulario de movimiento ----------

// Muestra u oculta campos según el tipo de movimiento
function ajustarFormulario() {
  const f = form.elements;
  const tipo = f.tipo.value;

  $('etiquetaSucursal').textContent = tipo === 'traspaso' ? 'Sucursal de origen' : 'Sucursal';
  $('campoDestino').hidden = tipo !== 'traspaso';
  f.sucursalDestinoId.required = tipo === 'traspaso';

  $('etiquetaCantidad').textContent = tipo === 'ajuste' ? 'Existencia real (lo que contaste)' : 'Cantidad';
  f.cantidad.min = tipo === 'ajuste' ? 0 : 1;

  const motivos = Object.entries(MOTIVOS[tipo]).map(([valor, texto]) => ({ valor, texto }));
  llenarSelect(f.motivo, motivos);
  $('campoMotivo').hidden = motivos.length === 1; // traspaso y ajuste solo tienen un motivo

  $('campoCosto').hidden = tipo !== 'entrada';
  $('etiquetaNota').textContent = tipo === 'ajuste' ? 'Nota (obligatoria: explica la diferencia)' : 'Nota (opcional)';
  f.nota.required = tipo === 'ajuste';

  btnRegistrar.textContent = BOTON_TIPO[tipo];
  revisarCampoCita();
}

// La cita solo aplica a salidas por uso en consulta
async function revisarCampoCita() {
  const f = form.elements;
  const aplica = f.tipo.value === 'salida' && f.motivo.value === 'uso_consulta' && f.sucursalId.value;
  $('campoCita').hidden = !aplica;
  if (!aplica) {
    llenarSelect(f.citaId, [], '— Sin cita —');
    return;
  }
  try {
    const params = new URLSearchParams({ desde: hoy(), hasta: hoy(), sucursalId: f.sucursalId.value, limite: 100 });
    const r = await api('/api/citas?' + params.toString());
    if (!r.ok) return;
    const citas = r.datos.datos
      .filter((c) => !['cancelada', 'noAsistio'].includes(c.estado))
      .map((c) => ({
        valor: c._id,
        texto: horaLocal(c.inicio, c.sucursalId && c.sucursalId.zonaHoraria) + ' — ' + (c.pacienteId ? c.pacienteId.apellidos + ', ' + c.pacienteId.nombre : '—') + ' (' + c.motivo + ')'
      }));
    llenarSelect(f.citaId, citas, citas.length ? '— Sin cita —' : '— No hay citas hoy en esta sucursal —');
  } catch (error) {
    // si no se pueden cargar las citas, la salida se registra sin cita
  }
}

// Muestra cuánto hay del producto en la sucursal elegida
async function mostrarExistenciaActual() {
  const f = form.elements;
  existenciaActual.textContent = '';
  if (!f.productoId.value || !f.sucursalId.value) return;
  try {
    const params = new URLSearchParams({ productoId: f.productoId.value, sucursalId: f.sucursalId.value });
    const r = await api('/api/inventario/existencias?' + params.toString());
    if (!r.ok) return;
    const producto = productosEncontrados.find((p) => p._id === f.productoId.value);
    const unidad = producto ? producto.unidad : '';
    const e = r.datos.datos[0];
    existenciaActual.textContent = 'Existencia actual en esta sucursal: ' + (e ? e.cantidad : 0) + ' ' + unidad + '(s)'
      + (e && e.bajoMinimo ? ' — bajo mínimo (' + e.minimoEfectivo + ')' : '');
  } catch (error) {
    // el dato es solo informativo
  }
}

// Llena el formulario desde una fila de existencias
function prepararMovimiento(e, tipo) {
  const f = form.elements;
  f.tipo.value = tipo;
  ajustarFormulario();
  buscarProducto.value = '';
  const producto = { _id: e.producto._id, codigo: e.producto.codigo, nombre: e.producto.nombre, unidad: e.producto.unidad };
  f.sucursalId.value = e.sucursal._id;
  buscarProductos(producto);
  revisarCampoCita();
  mensajeForm.textContent = '';
  form.scrollIntoView();
  f.cantidad.focus();
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  mensajeForm.textContent = '';
  const f = form.elements;
  const tipo = f.tipo.value;
  const cantidad = Number(f.cantidad.value);

  const datos = { productoId: f.productoId.value, nota: f.nota.value.trim() };
  if (tipo === 'traspaso') {
    datos.sucursalOrigenId = f.sucursalId.value;
    datos.sucursalDestinoId = f.sucursalDestinoId.value;
    if (datos.sucursalOrigenId === datos.sucursalDestinoId) {
      mensajeForm.textContent = 'La sucursal de destino debe ser distinta a la de origen.';
      return;
    }
  } else {
    datos.sucursalId = f.sucursalId.value;
  }
  if (tipo === 'ajuste') datos.cantidadReal = cantidad;
  else datos.cantidad = cantidad;
  if (tipo === 'entrada' || tipo === 'salida') datos.motivo = f.motivo.value;
  if (tipo === 'entrada' && f.costoUnitario.value !== '') datos.costoUnitario = Number(f.costoUnitario.value);
  if (tipo === 'salida' && f.citaId.value) datos.citaId = f.citaId.value;

  btnRegistrar.disabled = true; // evita doble clic y movimientos repetidos
  try {
    const r = await api('/api/inventario/' + RUTA_TIPO[tipo], 'POST', datos);
    if (!r.ok) {
      mensajeForm.textContent = r.datos.msg || 'No se pudo registrar el movimiento.';
      return;
    }
    const m = r.datos;
    const unidad = m.productoId ? m.productoId.unidad : '';
    const registrado = { entrada: 'Entrada registrada', salida: 'Salida registrada', traspaso: 'Traspaso registrado', ajuste: 'Ajuste registrado' };
    let texto = registrado[tipo] + '. ' + (m.productoId ? m.productoId.nombre : '') + ': '
      + m.existenciaAntes + ' → ' + m.existenciaDespues + ' ' + unidad + '(s)';
    if (tipo === 'traspaso') texto += ' en origen; destino: ' + m.destinoAntes + ' → ' + m.destinoDespues;
    // Se limpian cantidad, costo y nota; se conservan tipo, producto y sucursal para registrar otro igual rápido
    f.cantidad.value = '';
    f.costoUnitario.value = '';
    f.nota.value = '';
    f.citaId.value = '';
    await Promise.all([cargarExistencias(), cargarMovimientos(), cargarResumen(), mostrarExistenciaActual()]);
    mensajeForm.textContent = texto + '.';
  } catch (error) {
    mensajeForm.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  } finally {
    btnRegistrar.disabled = false;
  }
});

// ---------- Resumen ----------

async function cargarResumen() {
  try {
    const r = await api('/api/inventario/resumen');
    if (!r.ok) return;
    const { totales, porSucursal, masUsados, diasMasUsados } = r.datos;
    $('resumenTotales').textContent = 'Valor total del inventario: ' + dinero.format(totales.valor)
      + ' · Bajo mínimo: ' + totales.bajoMinimo + ' · Agotados: ' + totales.agotados;

    const tabla = $('tablaResumen');
    tabla.innerHTML = '';
    for (const s of porSucursal) {
      const tr = document.createElement('tr');
      for (const valor of [s.nombre, s.productos, s.unidades, dinero.format(s.valor), s.bajoMinimo, s.agotados]) crearCelda(tr, valor);
      tabla.appendChild(tr);
    }
    if (!porSucursal.length) {
      const tr = document.createElement('tr');
      crearCelda(tr, 'Todavía no hay existencias. Registra una entrada para empezar.').colSpan = 6;
      tabla.appendChild(tr);
    }

    $('masUsados').textContent = masUsados.length
      ? 'Más usados en los últimos ' + diasMasUsados + ' días: '
        + masUsados.map((p) => p.nombre + ' (' + p.cantidad + ' ' + p.unidad + '(s))').join(', ')
      : '';
  } catch (error) {
    // el resumen es informativo; los errores se muestran en las otras secciones
  }
}

// ---------- Existencias ----------

function estadoExistencia(e) {
  if (e.cantidad === 0) return 'Agotado';
  if (e.bajoMinimo) return 'Bajo mínimo';
  return 'Suficiente';
}

function abrirConfig(e) {
  existenciaConfig = e;
  $('configDe').textContent = e.producto.codigo + ' — ' + e.producto.nombre + ' en ' + e.sucursal.nombre
    + ' (mínimo general del producto: ' + e.producto.stockMinimo + ')';
  formConfig.elements.minimo.value = e.minimo === undefined || e.minimo === null ? '' : e.minimo;
  formConfig.elements.ubicacion.value = e.ubicacion || '';
  mensajeConfig.textContent = '';
  seccionConfig.hidden = false;
  seccionConfig.scrollIntoView();
}

function verHistorial(e) {
  productoHistorial = { _id: e.producto._id, nombre: e.producto.codigo + ' — ' + e.producto.nombre };
  $('filtroProductoTexto').textContent = 'Mostrando solo: ' + productoHistorial.nombre;
  $('filtroProducto').hidden = false;
  paginaMov = 1;
  cargarMovimientos();
  $('filtroProducto').scrollIntoView();
}

function crearFilaExistencia(e) {
  const tr = document.createElement('tr');
  const minimo = e.minimoEfectivo ? e.minimoEfectivo + (e.minimo === undefined || e.minimo === null ? '' : ' (propio)') : '—';
  const valores = [
    e.producto.codigo,
    e.producto.nombre,
    e.sucursal.nombre,
    e.cantidad + ' ' + e.producto.unidad + '(s)',
    minimo,
    e.ubicacion || '—',
    dinero.format(e.valor),
    estadoExistencia(e)
  ];
  for (const valor of valores) crearCelda(tr, valor);

  const td = document.createElement('td');
  td.appendChild(crearBoton('Entrada', () => prepararMovimiento(e, 'entrada')));
  if (e.cantidad > 0) {
    td.appendChild(crearBoton('Salida', () => prepararMovimiento(e, 'salida')));
    td.appendChild(crearBoton('Traspasar', () => prepararMovimiento(e, 'traspaso')));
  }
  td.appendChild(crearBoton('Historial', () => verHistorial(e)));
  if (esPropietario) {
    td.appendChild(crearBoton('Ajustar', () => prepararMovimiento(e, 'ajuste')));
    td.appendChild(crearBoton('Mínimo / ubicación', () => abrirConfig(e)));
  }
  tr.appendChild(td);
  return tr;
}

async function cargarExistencias() {
  mensajeExistencias.textContent = 'Cargando...';
  try {
    const params = new URLSearchParams({ pagina: paginaEx, limite: LIMITE });
    const f = formFiltroEx.elements;
    if (f.buscar.value.trim()) params.set('buscar', f.buscar.value.trim());
    for (const nombre of ['sucursalId', 'categoria', 'estado']) if (f[nombre].value) params.set(nombre, f[nombre].value);

    const r = await api('/api/inventario/existencias?' + params.toString());
    if (!r.ok) {
      mensajeExistencias.textContent = r.datos.msg || 'No se pudieron cargar las existencias.';
      return;
    }
    const { datos, total, paginas } = r.datos;
    if (!datos.length && paginaEx > 1 && paginas > 0) {
      paginaEx = paginas;
      return cargarExistencias();
    }
    tablaExistencias.innerHTML = '';
    for (const e of datos) tablaExistencias.appendChild(crearFilaExistencia(e));
    mensajeExistencias.textContent = total ? '' : 'No hay existencias que coincidan.';
    pintarPaginacion('Ex', paginaEx, paginas, total, 'registros');
  } catch (error) {
    mensajeExistencias.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

formConfig.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!existenciaConfig) return;
  mensajeConfig.textContent = '';
  const f = formConfig.elements;
  const datos = {
    minimo: f.minimo.value === '' ? null : Number(f.minimo.value), // vacío = usar el del producto
    ubicacion: f.ubicacion.value.trim()
  };
  try {
    const r = await api('/api/inventario/existencias/' + existenciaConfig._id, 'PUT', datos);
    if (!r.ok) {
      mensajeConfig.textContent = r.datos.msg || 'No se pudo guardar.';
      return;
    }
    seccionConfig.hidden = true;
    existenciaConfig = null;
    await Promise.all([cargarExistencias(), cargarResumen()]);
    mensajeExistencias.textContent = 'Mínimo y ubicación guardados.';
  } catch (error) {
    mensajeConfig.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
});

// ---------- Historial de movimientos ----------

function crearFilaMovimiento(m) {
  const tr = document.createElement('tr');
  const unidad = m.productoId ? m.productoId.unidad : '';
  const origen = m.sucursalId ? m.sucursalId.nombre : '—';
  let sucursal = origen;
  let existencia = m.existenciaAntes + ' → ' + m.existenciaDespues;
  if (m.tipo === 'traspaso') {
    const destino = m.sucursalDestinoId ? m.sucursalDestinoId.nombre : '—';
    sucursal = origen + ' → ' + destino;
    existencia = origen + ': ' + m.existenciaAntes + ' → ' + m.existenciaDespues
      + ' / ' + destino + ': ' + m.destinoAntes + ' → ' + m.destinoDespues;
  }
  // En el ajuste la cantidad es la diferencia; se muestra con signo
  let cantidad = m.cantidad + ' ' + unidad + '(s)';
  if (m.tipo === 'ajuste') cantidad = (m.existenciaDespues >= m.existenciaAntes ? '+' : '−') + cantidad;
  if (m.tipo === 'entrada') cantidad = '+' + cantidad;
  if (m.tipo === 'salida') cantidad = '−' + cantidad;

  let nota = m.nota || '';
  if (m.citaId) nota = 'Cita ' + horaLocal(m.citaId.inicio, m.sucursalId && m.sucursalId.zonaHoraria) + ' (' + m.citaId.motivo + ')' + (nota ? '. ' + nota : '');
  if (m.tipo === 'entrada' && m.costoUnitario !== undefined) nota = dinero.format(m.costoUnitario) + ' c/u' + (nota ? '. ' + nota : '');

  const valores = [
    fechaHora(m.createdAt),
    TIPOS[m.tipo] || m.tipo,
    (MOTIVOS[m.tipo] && MOTIVOS[m.tipo][m.motivo]) || m.motivo,
    m.productoId ? m.productoId.codigo + ' — ' + m.productoId.nombre : '—',
    cantidad,
    sucursal,
    existencia,
    m.usuarioId ? m.usuarioId.nombre : '—',
    nota || '—'
  ];
  for (const valor of valores) crearCelda(tr, valor);
  return tr;
}

async function cargarMovimientos() {
  mensajeMovimientos.textContent = 'Cargando...';
  try {
    const params = new URLSearchParams({ pagina: paginaMov, limite: LIMITE });
    const f = formFiltroMov.elements;
    for (const nombre of ['tipo', 'sucursalId', 'desde', 'hasta']) if (f[nombre].value) params.set(nombre, f[nombre].value);
    if (productoHistorial) params.set('productoId', productoHistorial._id);

    const r = await api('/api/inventario/movimientos?' + params.toString());
    if (!r.ok) {
      mensajeMovimientos.textContent = r.datos.msg || 'No se pudo cargar el historial.';
      return;
    }
    const { datos, total, paginas } = r.datos;
    if (!datos.length && paginaMov > 1 && paginas > 0) {
      paginaMov = paginas;
      return cargarMovimientos();
    }
    tablaMovimientos.innerHTML = '';
    for (const m of datos) tablaMovimientos.appendChild(crearFilaMovimiento(m));
    mensajeMovimientos.textContent = total ? '' : 'No hay movimientos que coincidan.';
    pintarPaginacion('Mov', paginaMov, paginas, total, 'movimientos');
  } catch (error) {
    mensajeMovimientos.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
}

// ---------- Eventos ----------

form.elements.tipo.addEventListener('change', () => {
  mensajeForm.textContent = '';
  ajustarFormulario();
});
form.elements.motivo.addEventListener('change', revisarCampoCita);
form.elements.sucursalId.addEventListener('change', () => {
  mostrarExistenciaActual();
  revisarCampoCita();
});
form.elements.productoId.addEventListener('change', mostrarExistenciaActual);

// Enter en la búsqueda de producto busca, no envía el movimiento
buscarProducto.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    buscarProductos();
  }
});
$('btnBuscarProducto').addEventListener('click', () => buscarProductos());

$('btnCerrarConfig').addEventListener('click', () => {
  seccionConfig.hidden = true;
  existenciaConfig = null;
});

formFiltroEx.addEventListener('submit', (evento) => {
  evento.preventDefault();
  paginaEx = 1;
  cargarExistencias();
});
for (const nombre of ['sucursalId', 'categoria', 'estado']) {
  formFiltroEx.elements[nombre].addEventListener('change', () => { paginaEx = 1; cargarExistencias(); });
}
$('btnAnteriorEx').addEventListener('click', () => { if (paginaEx > 1) { paginaEx--; cargarExistencias(); } });
$('btnSiguienteEx').addEventListener('click', () => { paginaEx++; cargarExistencias(); });

formFiltroMov.addEventListener('submit', (evento) => {
  evento.preventDefault();
  paginaMov = 1;
  cargarMovimientos();
});
for (const nombre of ['tipo', 'sucursalId']) {
  formFiltroMov.elements[nombre].addEventListener('change', () => { paginaMov = 1; cargarMovimientos(); });
}
$('btnQuitarProducto').addEventListener('click', () => {
  productoHistorial = null;
  $('filtroProducto').hidden = true;
  paginaMov = 1;
  cargarMovimientos();
});
$('btnAnteriorMov').addEventListener('click', () => { if (paginaMov > 1) { paginaMov--; cargarMovimientos(); } });
$('btnSiguienteMov').addEventListener('click', () => { paginaMov++; cargarMovimientos(); });

async function iniciar() {
  ajustarFormulario();
  try {
    await Promise.all([cargarSucursales(), cargarCategorias()]);
  } catch (error) {
    mensajeForm.textContent = 'No se pudo conectar con el servidor. Intenta de nuevo.';
  }
  revisarCampoCita();
  buscarProductos();
  cargarResumen();
  cargarExistencias();
  cargarMovimientos();
}

if (sesion) iniciar();
