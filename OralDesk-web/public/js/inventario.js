const sesion = validarAcceso();
const esPropietario = sesion && sesion.usuario.rol === 'propietario';

const TIPOS = { entrada: 'Entrada', salida: 'Salida', traspaso: 'Traspaso', ajuste: 'Ajuste' };
const DESCRIPCION_TIPO = {
  entrada: 'Llega producto a la sucursal: una compra, una donación o una devolución.',
  salida: 'Se usa en una consulta o se da de baja por caducado, dañado o perdido.',
  traspaso: 'Pasa producto de una sucursal a otra.',
  ajuste: 'Deja la existencia igual a lo que contaste físicamente.'
};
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
const REGISTRADO = {
  entrada: 'Entrada registrada', salida: 'Salida registrada',
  traspaso: 'Traspaso registrado', ajuste: 'Ajuste registrado'
};
const RUTA_TIPO = { entrada: 'entradas', salida: 'salidas', traspaso: 'traspasos', ajuste: 'ajustes' };
const LIMITE = 20;
const dinero = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const dineroRedondo = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const dineroCompacto = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', notation: 'compact', maximumFractionDigits: 1 });
const $ = (id) => document.getElementById(id);

// Formulario de movimiento
const form = $('formMovimiento');
const mensajeForm = $('mensajeForm');
const buscarProducto = $('buscarProducto');
const existenciaActual = $('existenciaActual');
const btnRegistrar = $('btnRegistrar');
// Mínimo y ubicación
const dialogoConfig = $('dialogoConfig');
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
let productoHistorial = null;  // { _id, nombre } cuando el historial se filtra por un producto
let existenciaConfig = null;   // existencia que se está configurando en el diálogo
let productosEncontrados = []; // resultados de la búsqueda (para saber la unidad)
let turnoExistencia = 0;       // evita mostrar la existencia de una selección anterior

// El ajuste solo lo puede hacer el propietario
if (!esPropietario) form.querySelector('input[name="tipo"][value="ajuste"]').closest('label').remove();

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
  const fecha = new Date(iso);
  const opciones = { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' };
  if (fecha.getFullYear() !== new Date().getFullYear()) opciones.year = 'numeric';
  return fecha.toLocaleString('es-MX', opciones);
}

// En las tarjetas: sin centavos y, si es muy grande, abreviado ($2.4 M)
function dineroTarjeta(valor) {
  return valor >= 1000000 ? dineroCompacto.format(valor) : dineroRedondo.format(valor);
}

// new Option() pone el texto como texto, nunca como HTML
function llenarSelect(select, opciones, primera) {
  const anterior = select.value;
  select.innerHTML = '';
  if (primera) select.appendChild(new Option(primera, ''));
  for (const o of opciones) select.appendChild(new Option(o.texto, o.valor));
  if ([...select.options].some((o) => o.value === anterior)) select.value = anterior;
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

// Texto principal con una línea secundaria debajo (por ejemplo, nombre y código)
function dosLineas(principal, secundaria) {
  const fragmento = document.createDocumentFragment();
  const linea = document.createElement('span');
  linea.textContent = principal;
  fragmento.appendChild(linea);
  if (secundaria) {
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = secundaria;
    fragmento.appendChild(sub);
  }
  return fragmento;
}

// Si todo cabe en una página, la paginación se oculta
function pintarPaginacion(prefijo, pagina, paginas, total, nombre) {
  $('contador' + prefijo).textContent = total ? total + ' ' + nombre : '';
  $('paginacion' + prefijo).hidden = paginas <= 1;
  $('infoPagina' + prefijo).textContent = 'Página ' + pagina + ' de ' + paginas;
  $('btnAnterior' + prefijo).disabled = pagina <= 1;
  $('btnSiguiente' + prefijo).disabled = pagina >= paginas;
}

// ---------- Catálogos para los selects ----------

async function cargarSucursales() {
  const r = await api('/api/sucursales?activo=true');
  if (!r.ok) {
    avisar(mensajeForm, r.datos.msg || 'No se pudieron cargar las sucursales.', 'error');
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
      avisar(mensajeForm, r.datos.msg || 'No se pudieron buscar los productos.', 'error');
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
    avisar(mensajeForm, 'No se pudo conectar con el servidor. Intenta de nuevo.', 'error');
  }
}

// ---------- Formulario de movimiento ----------

// Muestra u oculta campos según el tipo de movimiento
function ajustarFormulario() {
  const f = form.elements;
  const tipo = f.tipo.value;

  $('descripcionTipo').textContent = DESCRIPCION_TIPO[tipo];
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
  const turno = ++turnoExistencia;
  if (!f.productoId.value || !f.sucursalId.value) {
    existenciaActual.textContent = 'Elige un producto y una sucursal para ver cuánto hay.';
    return;
  }
  try {
    const params = new URLSearchParams({ productoId: f.productoId.value, sucursalId: f.sucursalId.value });
    const r = await api('/api/inventario/existencias?' + params.toString());
    if (!r.ok || turno !== turnoExistencia) return; // llegó tarde: ya se eligió otra cosa
    const producto = productosEncontrados.find((p) => p._id === f.productoId.value);
    const unidad = producto ? producto.unidad : '';
    const e = r.datos.datos[0];
    if (!e) {
      existenciaActual.textContent = 'Todavía no hay en esta sucursal.';
      return;
    }
    existenciaActual.textContent = 'Hay ' + conUnidad(e.cantidad, unidad) + ' en esta sucursal';
    if (e.cantidad === 0) existenciaActual.appendChild(crearInsignia('Agotado', 'error'));
    else if (e.bajoMinimo) existenciaActual.appendChild(crearInsignia('Bajo mínimo (' + e.minimoEfectivo + ')', 'aviso'));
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
  f.sucursalId.value = e.sucursal._id;
  buscarProductos({ _id: e.producto._id, codigo: e.producto.codigo, nombre: e.producto.nombre, unidad: e.producto.unidad });
  revisarCampoCita();
  avisar(mensajeForm, '');
  // Con el formulario fijo a la derecha no hay que mover la página; en pantallas chicas sí
  asegurarVisible(form);
  f.cantidad.focus();
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const f = form.elements;
  const tipo = f.tipo.value;
  const cantidad = Number(f.cantidad.value);

  const datos = { productoId: f.productoId.value, nota: f.nota.value.trim() };
  if (tipo === 'traspaso') {
    datos.sucursalOrigenId = f.sucursalId.value;
    datos.sucursalDestinoId = f.sucursalDestinoId.value;
    if (datos.sucursalOrigenId === datos.sucursalDestinoId) {
      avisar(mensajeForm, 'La sucursal de destino debe ser distinta a la de origen.', 'error');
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

  // La línea del mensaje anterior se queda: el botón deshabilitado ya indica que se está guardando
  btnRegistrar.disabled = true;
  let registrado = false;
  try {
    const r = await api('/api/inventario/' + RUTA_TIPO[tipo], 'POST', datos);
    if (!r.ok) {
      avisar(mensajeForm, r.datos.msg || 'No se pudo registrar el movimiento.', 'error');
      return;
    }
    const m = r.datos;
    const unidad = m.productoId ? m.productoId.unidad : '';
    let texto = REGISTRADO[tipo] + '. ' + (m.productoId ? m.productoId.nombre : '') + ': '
      + m.existenciaAntes + ' → ' + conUnidad(m.existenciaDespues, unidad);
    if (tipo === 'traspaso') texto += ' en origen; en destino: ' + m.destinoAntes + ' → ' + m.destinoDespues;
    // Se limpian cantidad, costo y nota; tipo, producto y sucursal se quedan para registrar otro igual rápido
    f.cantidad.value = '';
    f.costoUnitario.value = '';
    f.nota.value = '';
    f.citaId.value = '';
    // La confirmación sale en cuanto responde el servidor; las tablas se actualizan después
    avisar(mensajeForm, texto + '.', 'ok');
    registrado = true;
  } catch (error) {
    avisar(mensajeForm, 'No se pudo conectar con el servidor. Intenta de nuevo.', 'error');
  } finally {
    btnRegistrar.disabled = false;
  }
  if (registrado) {
    cargarExistencias();
    cargarMovimientos();
    cargarResumen();
    mostrarExistenciaActual();
  }
});

// ---------- Resumen ----------

function pintarIndicador(nombre, total, tono, textoAlerta, textoOk) {
  $('total' + nombre).textContent = total;
  $('estado' + nombre).replaceChildren(total > 0 ? crearInsignia(textoAlerta, tono) : crearInsignia(textoOk, 'ok'));
  $('indicador' + nombre).disabled = total === 0; // en cero no hay nada que ver
}

async function cargarResumen() {
  try {
    const r = await api('/api/inventario/resumen');
    if (!r.ok) return;
    const { totales, porSucursal, masUsados, diasMasUsados } = r.datos;

    $('valorTotal').textContent = dineroTarjeta(totales.valor);
    $('valorAyuda').textContent = porSucursal.length === 1 ? 'En 1 sucursal' : 'En ' + porSucursal.length + ' sucursales';
    pintarIndicador('Bajo', totales.bajoMinimo, 'aviso', 'Revisar', 'Todo en orden');
    pintarIndicador('Agotados', totales.agotados, 'error', 'Reponer', 'Ninguno');

    const tabla = $('tablaResumen');
    tabla.innerHTML = '';
    for (const s of porSucursal) {
      const tr = document.createElement('tr');
      crearCelda(tr, s.nombre);
      crearCelda(tr, s.productos, 'num');
      crearCelda(tr, s.unidades, 'num');
      crearCelda(tr, dinero.format(s.valor), 'num');
      crearCelda(tr, s.bajoMinimo, 'num');
      crearCelda(tr, s.agotados, 'num');
      tabla.appendChild(tr);
    }
    if (!porSucursal.length) {
      const tr = document.createElement('tr');
      crearCelda(tr, 'Todavía no hay existencias. Registra una entrada para empezar.').colSpan = 6;
      tabla.appendChild(tr);
    }

    $('tituloMasUsados').textContent = 'Más usados · últimos ' + diasMasUsados + ' días';
    const lista = $('masUsados');
    lista.innerHTML = '';
    for (const p of masUsados) {
      const li = document.createElement('li');
      const nombre = document.createElement('span');
      nombre.textContent = p.nombre;
      const cantidad = document.createElement('span');
      cantidad.className = 'cantidad';
      cantidad.textContent = conUnidad(p.cantidad, p.unidad);
      li.append(nombre, cantidad);
      lista.appendChild(li);
    }
    if (!masUsados.length) {
      const li = document.createElement('li');
      li.className = 'ayuda';
      li.textContent = 'Sin salidas en este periodo.';
      lista.appendChild(li);
    }
  } catch (error) {
    // el resumen es informativo; los errores se muestran en las otras secciones
  }
}

// Las tarjetas de "Bajo mínimo" y "Agotados" llevan a esos productos
function filtrarExistencias(estado) {
  formFiltroEx.elements.estado.value = estado;
  paginaEx = 1;
  cargarExistencias();
  desplazarA($('tarjetaExistencias'));
}

// ---------- Existencias ----------

function insigniaExistencia(e) {
  if (e.cantidad === 0) return crearInsignia('Agotado', 'error');
  if (e.bajoMinimo) return crearInsignia('Bajo mínimo', 'aviso');
  return crearInsignia('Suficiente', 'neutra', 'ok');
}

function abrirConfig(e) {
  existenciaConfig = e;
  $('configDe').textContent = e.producto.nombre + ' · ' + e.sucursal.nombre;
  $('configAyuda').textContent = 'Si lo dejas vacío se usa el mínimo general del producto (' + e.producto.stockMinimo + ').';
  formConfig.elements.minimo.value = e.minimo === undefined || e.minimo === null ? '' : e.minimo;
  formConfig.elements.ubicacion.value = e.ubicacion || '';
  avisar(mensajeConfig, '');
  dialogoConfig.showModal();
  formConfig.elements.minimo.focus();
}

function verHistorial(e) {
  productoHistorial = { _id: e.producto._id, nombre: e.producto.nombre + ' (' + e.producto.codigo + ')' };
  $('filtroProductoTexto').textContent = 'Solo ' + productoHistorial.nombre;
  $('filtroProducto').hidden = false;
  paginaMov = 1;
  cargarMovimientos();
  desplazarA($('tarjetaHistorial'));
}

function crearFilaExistencia(e) {
  const tr = document.createElement('tr');

  // Producto: nombre, y abajo el código con el acceso a su historial (el historial es del producto)
  const producto = dosLineas(e.producto.nombre, e.producto.codigo + ' · ');
  const historial = crearBoton('Historial', () => verHistorial(e), 'boton discreto mini enlace');
  historial.setAttribute('aria-label', 'Ver historial de ' + e.producto.nombre);
  producto.lastChild.appendChild(historial);
  crearCelda(tr, producto);
  crearCelda(tr, dosLineas(e.sucursal.nombre, e.ubicacion));
  // Cantidad arriba; su valor en pesos como dato secundario
  crearCelda(tr, dosLineas(conUnidad(e.cantidad, e.producto.unidad), dinero.format(e.valor)), 'num');

  // El mínimo se edita ahí mismo, junto al dato que cambia
  const tdMinimo = crearCelda(tr, e.minimoEfectivo ? String(e.minimoEfectivo) : '—', 'num');
  if (e.minimo !== undefined && e.minimo !== null) tdMinimo.title = 'Mínimo propio de esta sucursal';
  if (esPropietario) {
    const editar = crearBoton('Editar', () => abrirConfig(e), 'boton discreto mini');
    editar.setAttribute('aria-label', 'Editar mínimo y ubicación de ' + e.producto.nombre + ' en ' + e.sucursal.nombre);
    tdMinimo.append(' ', editar);
  }

  crearCelda(tr, insigniaExistencia(e));

  const acciones = document.createElement('div');
  acciones.className = 'acciones';
  acciones.appendChild(crearBoton('Entrada', () => prepararMovimiento(e, 'entrada')));
  if (e.cantidad > 0) {
    acciones.appendChild(crearBoton('Salida', () => prepararMovimiento(e, 'salida')));
    acciones.appendChild(crearBoton('Traspasar', () => prepararMovimiento(e, 'traspaso')));
  }
  if (esPropietario) acciones.appendChild(crearBoton('Ajustar', () => prepararMovimiento(e, 'ajuste')));
  crearCelda(tr, acciones);
  return tr;
}

async function cargarExistencias() {
  avisar(mensajeExistencias, 'Cargando…', 'cargando');
  try {
    const params = new URLSearchParams({ pagina: paginaEx, limite: LIMITE });
    const f = formFiltroEx.elements;
    if (f.buscar.value.trim()) params.set('buscar', f.buscar.value.trim());
    for (const nombre of ['sucursalId', 'categoria', 'estado']) if (f[nombre].value) params.set(nombre, f[nombre].value);

    const r = await api('/api/inventario/existencias?' + params.toString());
    if (!r.ok) {
      avisar(mensajeExistencias, r.datos.msg || 'No se pudieron cargar las existencias.', 'error');
      return;
    }
    const { datos, total, paginas } = r.datos;
    if (!datos.length && paginaEx > 1 && paginas > 0) {
      paginaEx = paginas;
      return cargarExistencias();
    }
    tablaExistencias.innerHTML = '';
    for (const e of datos) tablaExistencias.appendChild(crearFilaExistencia(e));
    avisar(mensajeExistencias, total ? '' : 'No hay existencias que coincidan.');
    pintarPaginacion('Ex', paginaEx, paginas, total, total === 1 ? 'registro' : 'registros');
  } catch (error) {
    avisar(mensajeExistencias, 'No se pudo conectar con el servidor. Intenta de nuevo.', 'error');
  }
}

// ---------- Diálogo de mínimo y ubicación ----------

formConfig.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!existenciaConfig) return;
  const f = formConfig.elements;
  const datos = {
    minimo: f.minimo.value === '' ? null : Number(f.minimo.value), // vacío = usar el del producto
    ubicacion: f.ubicacion.value.trim()
  };
  try {
    const r = await api('/api/inventario/existencias/' + existenciaConfig._id, 'PUT', datos);
    if (!r.ok) {
      avisar(mensajeConfig, r.datos.msg || 'No se pudo guardar.', 'error');
      return;
    }
    dialogoConfig.close();
    await Promise.all([cargarExistencias(), cargarResumen()]);
    avisar(mensajeExistencias, 'Mínimo y ubicación guardados.', 'ok');
  } catch (error) {
    avisar(mensajeConfig, 'No se pudo conectar con el servidor. Intenta de nuevo.', 'error');
  }
});

$('btnCerrarConfig').addEventListener('click', () => dialogoConfig.close());
dialogoConfig.addEventListener('close', () => { existenciaConfig = null; });

// Un clic en el fondo oscuro cierra el diálogo (solo si el clic empezó y terminó ahí)
let pulsoEnFondo = false;
dialogoConfig.addEventListener('pointerdown', (e) => { pulsoEnFondo = e.target === dialogoConfig; });
dialogoConfig.addEventListener('click', (e) => {
  if (pulsoEnFondo && e.target === dialogoConfig) dialogoConfig.close();
});

// ---------- Historial de movimientos ----------

function crearFilaMovimiento(m) {
  const tr = document.createElement('tr');
  const unidad = m.productoId ? m.productoId.unidad : '';
  const origen = m.sucursalId ? m.sucursalId.nombre : '—';
  const destino = m.sucursalDestinoId ? m.sucursalDestinoId.nombre : '—';

  // Cuándo y quién
  crearCelda(tr, dosLineas(fechaHora(m.createdAt), m.usuarioId ? m.usuarioId.nombre : ''), 'sin-corte');

  // Tipo (insignia) y motivo
  const movimiento = document.createDocumentFragment();
  movimiento.appendChild(crearInsignia(TIPOS[m.tipo] || m.tipo, 'info', m.tipo));
  if (m.tipo === 'entrada' || m.tipo === 'salida' || m.tipo === 'ajuste') {
    const motivo = document.createElement('span');
    motivo.className = 'sub';
    motivo.textContent = (MOTIVOS[m.tipo] && MOTIVOS[m.tipo][m.motivo]) || m.motivo;
    movimiento.appendChild(motivo);
  }
  crearCelda(tr, movimiento);

  crearCelda(tr, m.productoId ? dosLineas(m.productoId.nombre, m.productoId.codigo) : '—');

  // En el ajuste la cantidad es la diferencia; se muestra con signo
  let signo = '';
  if (m.tipo === 'entrada') signo = '+';
  if (m.tipo === 'salida') signo = '−';
  if (m.tipo === 'ajuste') signo = m.existenciaDespues >= m.existenciaAntes ? '+' : '−';
  crearCelda(tr, signo + conUnidad(m.cantidad, unidad), 'num');

  if (m.tipo === 'traspaso') {
    crearCelda(tr, origen + ' → ' + destino);
    crearCelda(tr, dosLineas(origen + ': ' + m.existenciaAntes + ' → ' + m.existenciaDespues,
      destino + ': ' + m.destinoAntes + ' → ' + m.destinoDespues), 'num');
  } else {
    crearCelda(tr, origen);
    crearCelda(tr, m.existenciaAntes + ' → ' + m.existenciaDespues, 'num');
  }

  let nota = m.nota || '';
  if (m.citaId) nota = 'Cita ' + horaLocal(m.citaId.inicio, m.sucursalId && m.sucursalId.zonaHoraria) + ' (' + m.citaId.motivo + ')' + (nota ? '. ' + nota : '');
  if (m.tipo === 'entrada' && m.costoUnitario !== undefined) nota = dinero.format(m.costoUnitario) + ' c/u' + (nota ? '. ' + nota : '');
  crearCelda(tr, nota || '—');
  return tr;
}

async function cargarMovimientos() {
  avisar(mensajeMovimientos, 'Cargando…', 'cargando');
  try {
    const params = new URLSearchParams({ pagina: paginaMov, limite: LIMITE });
    const f = formFiltroMov.elements;
    for (const nombre of ['tipo', 'sucursalId', 'desde', 'hasta']) if (f[nombre].value) params.set(nombre, f[nombre].value);
    if (productoHistorial) params.set('productoId', productoHistorial._id);

    const r = await api('/api/inventario/movimientos?' + params.toString());
    if (!r.ok) {
      avisar(mensajeMovimientos, r.datos.msg || 'No se pudo cargar el historial.', 'error');
      return;
    }
    const { datos, total, paginas } = r.datos;
    if (!datos.length && paginaMov > 1 && paginas > 0) {
      paginaMov = paginas;
      return cargarMovimientos();
    }
    tablaMovimientos.innerHTML = '';
    for (const m of datos) tablaMovimientos.appendChild(crearFilaMovimiento(m));
    avisar(mensajeMovimientos, total ? '' : 'No hay movimientos que coincidan.');
    pintarPaginacion('Mov', paginaMov, paginas, total, total === 1 ? 'movimiento' : 'movimientos');
  } catch (error) {
    avisar(mensajeMovimientos, 'No se pudo conectar con el servidor. Intenta de nuevo.', 'error');
  }
}

// ---------- Eventos ----------

$('selectorTipo').addEventListener('change', () => {
  avisar(mensajeForm, '');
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

$('indicadorBajo').addEventListener('click', () => filtrarExistencias('bajo'));
$('indicadorAgotados').addEventListener('click', () => filtrarExistencias('agotado'));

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
    avisar(mensajeForm, 'No se pudo conectar con el servidor. Intenta de nuevo.', 'error');
  }
  revisarCampoCita();
  buscarProductos();
  cargarResumen();
  cargarExistencias();
  cargarMovimientos();
}

if (sesion) iniciar();
