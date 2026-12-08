const sesion = validarAcceso();
const esPropietario = sesion && sesion.usuario.rol === 'propietario';

const TIPOS = { entrada: 'Entrada', salida: 'Salida', traspaso: 'Traspaso', ajuste: 'Ajuste' };
const DESCRIPCION_TIPO = {
  entrada: 'Llega producto a la sucursal: una compra, una donación o una devolución',
  salida: 'Se usa en una consulta o se da de baja por caducado, dañado o perdido',
  traspaso: 'Pasa producto de una sucursal a otra',
  ajuste: 'Deja la existencia igual a lo que contaste físicamente'
};

const MOTIVOS = {
  entrada: { compra: 'Compra', donacion: 'Donación', devolucion: 'Devolución', inventario_inicial: 'Inventario inicial' },
  salida: { uso_consulta: 'Uso en consulta', caducado: 'Caducado', danado: 'Dañado', perdida: 'Pérdida', otro: 'Otro' },
  traspaso: { traspaso: 'Traspaso' },
  ajuste: { conteo_fisico: 'Conteo físico' }
};

const TITULO_TIPO = { entrada: 'Nueva entrada', salida: 'Nueva salida', traspaso: 'Nuevo traspaso', ajuste: 'Nuevo ajuste' };
const BOTON_TIPO = {
  entrada: 'Registrar entrada', salida: 'Registrar salida',
  traspaso: 'Registrar traspaso', ajuste: 'Guardar ajuste'
};
const CANCELAR_TIPO = {
  entrada: 'Cancelar entrada', salida: 'Cancelar salida',
  traspaso: 'Cancelar traspaso', ajuste: 'Cancelar ajuste'
};

const REGISTRADO = {
  entrada: 'Entrada registrada', salida: 'Salida registrada',
  traspaso: 'Traspaso registrado', ajuste: 'Ajuste registrado'
};

const RUTA_TIPO = { entrada: 'entradas', salida: 'salidas', traspaso: 'traspasos', ajuste: 'ajustes' };
const dineroRedondo = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const dineroCompacto = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', notation: 'compact', maximumFractionDigits: 1 });

// Diálogo de movimiento
const dialogoMovimiento = $('dialogoMovimiento');
const form = $('formMovimiento');
const campos = form.elements;
const tituloMov = $('tituloMovimiento');
const campoCantidad = $('campoCantidad');
const buscarProducto = $('buscarProducto');
const existenciaActual = $('existenciaActual');
const btnRegistrar = $('btnRegistrar');
const btnCancelarMov = $('btnCancelarMov');
const btnNuevoMov = $('btnNuevoMov');
// Mínimo y ubicación
const dialogoConfig = $('dialogoConfig');
const formConfig = $('formConfig');
// Existencias
const formFiltroEx = $('formFiltroExistencias');
const tablaExistencias = $('tablaExistencias');
// Movimientos
const formFiltroMov = $('formFiltroMovimientos');
const tablaMovimientos = $('tablaMovimientos');

let paginaEx = 1;
let paginaMov = 1;
let productoHistorial = null;  // { _id, nombre } cuando el historial se filtra por un producto
let existenciaConfig = null;   // existencia que se está configurando en el diálogo
let productosEncontrados = []; // resultados de la búsqueda (para saber la unidad)
let turnoExistencia = 0;       // evita mostrar la existencia de una selección anterior
let sucursalUnica = '';        // si solo hay una sucursal, se elige sola

// El ajuste solo lo puede hacer el propietario
if (!esPropietario) campos.tipo.forEach((radio) => { if (radio.value === 'ajuste') radio.closest('label').remove(); });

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

// ---------- Esqueletos de carga (filas fantasma mientras llegan los datos) ----------

const FILAS_ESQUELETO = 4;

const COLUMNAS_RESUMEN = [
  { ancho: 7 },                    // Sucursal
  { ancho: 2, clase: 'num' },      // Con existencia
  { ancho: 2.5, clase: 'num' },    // Unidades
  { ancho: 4, clase: 'num' },      // Valor
  { ancho: 2, clase: 'num' },      // Bajo mínimo
  { ancho: 2, clase: 'num' }       // Agotados
];

const COLUMNAS_EXISTENCIAS = [
  { ancho: 9, lineas: 2 },                                      // Producto: nombre y código
  { ancho: 6, lineas: 2 },                                      // Sucursal y ubicación
  { ancho: 4.5, lineas: 2, clase: 'num' },                      // Existencia y valor
  { ancho: 1.5, clase: 'num' },                                 // Mínimo
  { ancho: 5.5, alto: '1.5rem', extra: 'skeleton-pastilla' },   // Estado
  { circulos: esPropietario ? 4 : 3 }                           // Acciones                                       // Acciones
];

const COLUMNAS_MOVIMIENTOS = [
  { ancho: 6, lineas: 2 },         // Cuándo y quién
  { ancho: 5, lineas: 2 },         // Movimiento y motivo
  { ancho: 8, lineas: 2 },         // Producto: nombre y código
  { ancho: 3, clase: 'num' },      // Cantidad
  { ancho: 5 },                    // Sucursal
  { ancho: 5, clase: 'num' },      // Existencia
  { ancho: 7 }                     // Nota
];

function esqueletoMasUsado() {
  const par = document.createElement('div');
  par.className = 'esqueleto-par';
  par.append(Esqueleto.barra('55%', '.9rem'), Esqueleto.barra('4rem', '.9rem'));
  return par;
}

function esqueletoResumen() {
  Esqueleto.tabla($('tablaResumen'), 2, COLUMNAS_RESUMEN);
  Esqueleto.lista($('masUsados'), 3, esqueletoMasUsado);
}

function esqueletoExistencias() {
  Esqueleto.tabla(tablaExistencias, FILAS_ESQUELETO, COLUMNAS_EXISTENCIAS);
  Esqueleto.texto($('contadorEx'));
}

function esqueletoMovimientos() {
  Esqueleto.tabla(tablaMovimientos, FILAS_ESQUELETO, COLUMNAS_MOVIMIENTOS);
  Esqueleto.texto($('contadorMov'));
}

// Si una carga falla, las filas fantasma no se quedan para siempre
function errorTabla(tbody, columnas, texto, contador) {
  tbody.replaceChildren();
  if (contador) contador.textContent = '';
  filaVacia(tbody, columnas, texto);
}

// Desde el primer momento, antes de pedir nada al servidor
esqueletoResumen();
esqueletoExistencias();
esqueletoMovimientos();

// ---------- Validación con globos (ui.js) ----------

const hayValor = (c) => c.value !== '';
const esTraspaso = () => campos.tipo.value === 'traspaso';
const esAjuste = () => campos.tipo.value === 'ajuste';

const textoSucursal = () => (esTraspaso() ? 'Elige la sucursal de origen' : 'Elige una sucursal');
const destinoValido = (c) => c.value !== '' && c.value !== campos.sucursalId.value;
const textoDestino = (c) => (c.value === '' ? 'Elige la sucursal de destino' : 'La sucursal de destino debe ser distinta a la de origen');

function cantidadValida(c) {
  const n = Number(c.value);
  return c.value !== '' && Number.isInteger(n) && n >= Number(c.min) && n <= 100000;
}

function textoCantidad(c) {
  if (c.value === '') return esAjuste() ? 'Escribe la existencia que contaste' : 'Escribe la cantidad';
  return 'Escribe un número entero de ' + c.min + ' a 100,000';
}

const costoValido = (c) => c.value === '' || (Number(c.value) >= 0 && Number(c.value) <= 1000000);
const notaValida = (c) => !esAjuste() || c.value.trim() !== '';

const TEXTO_COSTO = 'El costo debe ser un número de 0 en adelante';
const TEXTO_NOTA = 'Explica la diferencia en la nota';

// Las reglas se revisan en el orden en que aparecen los campos
function reglasMovimiento() {
  const reglas = [
    { campo: campos.productoId, valido: hayValor, texto: 'Elige un producto' },
    { campo: campos.sucursalId, valido: hayValor, texto: textoSucursal }
  ];
  if (esTraspaso()) reglas.push({ campo: campos.sucursalDestinoId, valido: destinoValido, texto: textoDestino });
  reglas.push({ campo: campos.cantidad, valido: cantidadValida, texto: textoCantidad });
  if (campos.tipo.value === 'entrada') reglas.push({ campo: campos.costoUnitario, valido: costoValido, texto: TEXTO_COSTO });
  if (esAjuste()) reglas.push({ campo: campos.nota, valido: notaValida, texto: TEXTO_NOTA });
  return reglas;
}

function ocultarGlobos() {
  for (const campo of [campos.productoId, campos.sucursalId, campos.sucursalDestinoId, campos.cantidad, campos.costoUnitario, campos.nota]) {
    Globos.ocultar(campo);
  }
}

Globos.vincular(campos.productoId, { valido: hayValor, texto: 'Elige un producto' });
Globos.vincular(campos.sucursalId, { valido: hayValor, texto: textoSucursal });
Globos.vincular(campos.sucursalDestinoId, { valido: destinoValido, texto: textoDestino });
Globos.vincular(campos.cantidad, { valido: cantidadValida, texto: textoCantidad });
Globos.vincular(campos.costoUnitario, { valido: costoValido, texto: TEXTO_COSTO });
Globos.vincular(campos.nota, { valido: notaValida, texto: TEXTO_NOTA });

// ---------- Catálogos para los selects ----------

async function cargarSucursales() {
  try {
    const r = await api('/api/sucursales?activo=true');
    if (!r.ok) {
      Aviso.mostrar(r.datos.msg || 'No se pudieron cargar las sucursales');
      return;
    }
    const opciones = r.datos.map((s) => ({ valor: s._id, texto: s.nombre }));
    llenarSelect(campos.sucursalId, opciones, '— Elige una sucursal —');
    llenarSelect(campos.sucursalDestinoId, opciones, '— Elige la sucursal de destino —');
    llenarSelect(formFiltroEx.elements.sucursalId, opciones, 'Todas las sucursales');
    llenarSelect(formFiltroMov.elements.sucursalId, opciones, 'Todas las sucursales');
    if (opciones.length === 1) {
      sucursalUnica = opciones[0].valor;
      campos.sucursalId.value = sucursalUnica;
    }
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
  }
}

async function cargarCategorias() {
  try {
    const r = await api('/api/productos/opciones');
    if (!r.ok) return;
    llenarSelect(formFiltroEx.elements.categoria,
      r.datos.categorias.map((c) => ({ valor: c, texto: CATEGORIAS[c] || c })), 'Todas las categorías');
  } catch (error) {
    // el filtro de categoría es opcional
  }
}

// Busca productos activos para el select (máximo 50)
async function buscarProductos(seleccionado) {
  const params = new URLSearchParams({ activo: 'true', limite: 50 });
  const texto = buscarProducto.value.trim();
  if (texto) params.set('buscar', texto);
  try {
    const r = await api('/api/productos?' + params.toString());
    if (!r.ok) {
      Aviso.mostrar(r.datos.msg || 'No se pudieron buscar los productos');
      return;
    }
    productosEncontrados = r.datos.datos;
    if (seleccionado && !productosEncontrados.some((p) => p._id === seleccionado._id)) productosEncontrados.unshift(seleccionado);
    const opciones = productosEncontrados.map((p) => ({ valor: p._id, texto: p.codigo + ' — ' + p.nombre + ' (' + p.unidad + ')' }));
    llenarSelect(campos.productoId, opciones, opciones.length ? '— Elige un producto —' : '— Sin resultados —');
    if (seleccionado) campos.productoId.value = seleccionado._id;
    else if (opciones.length === 1) campos.productoId.value = opciones[0].valor;
    mostrarExistenciaActual();
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
  }
}

// ---------- Diálogo de movimiento ----------

// Muestra u oculta campos según el tipo de movimiento
function ajustarFormulario() {
  const tipo = campos.tipo.value;

  tituloMov.textContent = TITULO_TIPO[tipo];
  $('descripcionTipo').textContent = DESCRIPCION_TIPO[tipo];
  $('etiquetaSucursal').textContent = tipo === 'traspaso' ? 'Sucursal de origen' : 'Sucursal';
  $('campoDestino').hidden = tipo !== 'traspaso';

  $('etiquetaCantidad').textContent = tipo === 'ajuste' ? 'Existencia real (lo que contaste)' : 'Cantidad';
  campos.cantidad.min = tipo === 'ajuste' ? 0 : 1;

  const motivos = Object.entries(MOTIVOS[tipo]).map(([valor, texto]) => ({ valor, texto }));
  llenarSelect(campos.motivo, motivos);
  $('campoMotivo').hidden = motivos.length === 1; // traspaso y ajuste solo tienen un motivo
  campoCantidad.classList.toggle('completo', motivos.length === 1); // sin motivo al lado, la cantidad ocupa todo el ancho

  $('campoCosto').hidden = tipo !== 'entrada';
  $('etiquetaNota').textContent = tipo === 'ajuste' ? 'Nota (obligatoria: explica la diferencia)' : 'Nota (opcional)';

  btnRegistrar.textContent = BOTON_TIPO[tipo];
  btnCancelarMov.textContent = CANCELAR_TIPO[tipo];
  ocultarGlobos();
  revisarCampoCita();
}

// La cita solo aplica a salidas por uso en consulta
async function revisarCampoCita() {
  const aplica = campos.tipo.value === 'salida' && campos.motivo.value === 'uso_consulta' && campos.sucursalId.value;
  $('campoCita').hidden = !aplica;
  if (!aplica) {
    llenarSelect(campos.citaId, [], '— Sin cita —');
    return;
  }
  try {
    const params = new URLSearchParams({ desde: hoy(), hasta: hoy(), sucursalId: campos.sucursalId.value, limite: 100 });
    const r = await api('/api/citas?' + params.toString());
    if (!r.ok) return;
    const citas = r.datos.datos
      .filter((c) => !['cancelada', 'noAsistio'].includes(c.estado))
      .map((c) => ({
        valor: c._id,
        texto: horaLocal(c.inicio, c.sucursalId && c.sucursalId.zonaHoraria) + ' — ' + (c.pacienteId ? c.pacienteId.apellidos + ', ' + c.pacienteId.nombre : '—') + ' (' + c.motivo + ')'
      }));
    llenarSelect(campos.citaId, citas, citas.length ? '— Sin cita —' : '— No hay citas hoy en esta sucursal —');
  } catch (error) {
    // si no se pueden cargar las citas, la salida se registra sin cita
  }
}

// Muestra cuánto hay del producto en la sucursal elegida
async function mostrarExistenciaActual() {
  const turno = ++turnoExistencia;
  if (!campos.productoId.value || !campos.sucursalId.value) {
    existenciaActual.textContent = 'Elige un producto y una sucursal para ver cuánto hay';
    return;
  }
  try {
    const params = new URLSearchParams({ productoId: campos.productoId.value, sucursalId: campos.sucursalId.value });
    const r = await api('/api/inventario/existencias?' + params.toString());
    if (!r.ok || turno !== turnoExistencia) return; // llegó tarde: ya se eligió otra cosa
    const producto = productosEncontrados.find((p) => p._id === campos.productoId.value);
    const unidad = producto ? producto.unidad : '';
    const e = r.datos.datos[0];
    if (!e) {
      existenciaActual.textContent = 'Todavía no hay en esta sucursal';
      return;
    }
    existenciaActual.textContent = 'Hay ' + conUnidad(e.cantidad, unidad) + ' en esta sucursal';
    if (e.cantidad === 0) existenciaActual.appendChild(crearInsignia('Agotado', 'error'));
    else if (e.bajoMinimo) existenciaActual.appendChild(crearInsignia('Bajo stock (mínimo ' + e.minimoEfectivo + ')', 'alerta', 'aviso'));
  } catch (error) {
    // el dato es solo informativo
  }
}

// Abre el diálogo. Sin existencia: formulario vacío. Con una fila de existencias: ya trae producto y sucursal
function abrirMovimiento(tipo = 'entrada', e = null) {
  form.reset();
  campos.tipo.value = tipo;
  buscarProducto.value = '';
  if (sucursalUnica) campos.sucursalId.value = sucursalUnica;
  existenciaActual.textContent = 'Elige un producto y una sucursal para ver cuánto hay';
  ajustarFormulario();

  if (e) {
    campos.sucursalId.value = e.sucursal._id;
    buscarProductos({ _id: e.producto._id, codigo: e.producto.codigo, nombre: e.producto.nombre, unidad: e.producto.unidad });
    revisarCampoCita();
  } else {
    buscarProductos();
  }

  dialogoMovimiento.showModal();
  Globos.enfocar(e ? campos.cantidad : buscarProducto);
}

// Se cierre como se cierre (cancelar, Esc o guardado), se limpian los globos
dialogoMovimiento.addEventListener('close', ocultarGlobos);

btnNuevoMov.addEventListener('click', () => abrirMovimiento());
btnCancelarMov.addEventListener('click', () => dialogoMovimiento.close());

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!Globos.validar(reglasMovimiento())) return;

  const tipo = campos.tipo.value;
  const cantidad = Number(campos.cantidad.value);

  const datos = { productoId: campos.productoId.value, nota: campos.nota.value.trim() };
  if (tipo === 'traspaso') {
    datos.sucursalOrigenId = campos.sucursalId.value;
    datos.sucursalDestinoId = campos.sucursalDestinoId.value;
  } else {
    datos.sucursalId = campos.sucursalId.value;
  }
  if (tipo === 'ajuste') datos.cantidadReal = cantidad;
  else datos.cantidad = cantidad;
  if (tipo === 'entrada' || tipo === 'salida') datos.motivo = campos.motivo.value;
  if (tipo === 'entrada' && campos.costoUnitario.value !== '') datos.costoUnitario = Number(campos.costoUnitario.value);
  if (tipo === 'salida' && campos.citaId.value) datos.citaId = campos.citaId.value;

  btnRegistrar.disabled = true; // evita doble clic y movimientos duplicados
  Aviso.cargando('Registrando…');
  let registrado = false;
  try {
    const r = await api('/api/inventario/' + RUTA_TIPO[tipo], 'POST', datos);
    if (!r.ok) {
      Aviso.mostrar(r.datos.msg || 'No se pudo registrar el movimiento'); // el diálogo sigue abierto para corregir
      return;
    }
    const m = r.datos;
    const unidad = m.productoId ? m.productoId.unidad : '';
    let texto = REGISTRADO[tipo] + ' de ' + (m.productoId ? m.productoId.nombre : '') + ': '
      + m.existenciaAntes + ' ➜ ' + conUnidad(m.existenciaDespues, unidad);
    if (tipo === 'traspaso') texto += ' en origen; en destino: ' + m.destinoAntes + ' ➜ ' + m.destinoDespues;
    dialogoMovimiento.close();
    Aviso.mostrar(texto);
    registrado = true;
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
  } finally {
    btnRegistrar.disabled = false;
  }
  // Se actualizan sin filas fantasma y todo junto, para no tapar la confirmación
  if (registrado) refrescar(pedirResumen, () => pedirExistencias(true), () => pedirMovimientos(true));
});

// ---------- Carga de datos en dos fases ----------
// Cada sección pide sus datos y devuelve una función que los pinta. Así se espera a que
// lleguen todos y las filas fantasma desaparecen juntas.

async function refrescar(...pedidos) {
  const pintar = await Promise.all(pedidos.map((pedir) => pedir()));
  pintar.forEach((funcion) => funcion());
}

// ---------- Resumen ----------

function pintarIndicador(nombre, total, tono, icono, textoAlerta, textoOk) {
  $('total' + nombre).textContent = total;
  $('estado' + nombre).replaceChildren(total > 0 ? crearInsignia(textoAlerta, tono, icono) : crearInsignia(textoOk, 'ok'));
  $('indicador' + nombre).disabled = total === 0; // en cero no hay nada que ver
}

// Si el resumen no pudo cargar, las filas fantasma no se quedan para siempre
function sinDatoResumen() {
  for (const id of ['valorTotal', 'totalBajo', 'totalAgotados']) {
    if ($(id).querySelector('.skeleton')) $(id).textContent = '—';
  }
  for (const id of ['valorAyuda', 'estadoBajo', 'estadoAgotados']) {
    if ($(id).querySelector('.skeleton')) $(id).textContent = '';
  }
  const tabla = $('tablaResumen');
  if (tabla.querySelector('.skeleton')) errorTabla(tabla, 6, 'No se pudo cargar el resumen');
  const lista = $('masUsados');
  if (lista.querySelector('.skeleton')) lista.replaceChildren();
}

function pintarResumen(r) {
  if (!r || !r.ok) { sinDatoResumen(); return; } // el resumen es informativo; los errores se avisan en las otras secciones
  const { totales, porSucursal, masUsados, diasMasUsados } = r.datos;

  $('valorTotal').textContent = dineroTarjeta(totales.valor);
  $('valorAyuda').textContent = porSucursal.length === 1 ? 'En 1 sucursal' : 'En ' + porSucursal.length + ' sucursales';
  pintarIndicador('Bajo', totales.bajoMinimo, 'alerta', 'aviso', 'Revisar', 'Todo en orden');
  pintarIndicador('Agotados', totales.agotados, 'error', 'error', 'Reponer', 'Ninguno');

  const tabla = $('tablaResumen');
  tabla.replaceChildren();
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
  if (!porSucursal.length) filaVacia(tabla, 6, 'Todavía no hay existencias. Registra una entrada para empezar.');

  $('tituloMasUsados').textContent = 'Más usados · últimos ' + diasMasUsados + ' días';
  const lista = $('masUsados');
  lista.replaceChildren();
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
}

async function pedirResumen() {
  let r = null;
  try { r = await api('/api/inventario/resumen'); } catch (error) { /* se queda sin dato */ }
  return () => pintarResumen(r);
}

// Las tarjetas de "Bajo stock" y "Agotados" llevan a esos productos
function filtrarExistencias(estado) {
  formFiltroEx.elements.estado.value = estado;
  paginaEx = 1;
  cargarExistencias();
  desplazarA($('tarjetaExistencias'));
}

// ---------- Existencias ----------

function insigniaExistencia(e) {
  if (e.cantidad === 0) return crearInsignia('Agotado', 'error');
  if (e.bajoMinimo) return crearInsignia('Bajo stock', 'alerta', 'aviso');
  return crearInsignia('Suficiente', 'neutra', 'ok');
}

function abrirConfig(e) {
  existenciaConfig = e;
  $('configDe').textContent = e.producto.nombre + ' · ' + e.sucursal.nombre;
  $('configAyuda').textContent = 'Si lo dejas vacío se usa el mínimo general del producto (' + e.producto.stockMinimo + ')';
  formConfig.elements.minimo.value = e.minimo === undefined || e.minimo === null ? '' : e.minimo;
  formConfig.elements.ubicacion.value = e.ubicacion || '';
  Globos.ocultar(formConfig.elements.minimo);
  dialogoConfig.showModal();
  Globos.enfocar(formConfig.elements.minimo);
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

  const producto = dosLineas(e.producto.nombre, e.producto.codigo + ' · ');
  const historial = crearBoton('Historial', () => verHistorial(e), 'boton discreto mini enlace');
  historial.setAttribute('aria-label', 'Ver historial de ' + e.producto.nombre);
  producto.lastChild.appendChild(historial);

  crearCelda(tr, producto);
  crearCelda(tr, dosLineas(e.sucursal.nombre, e.ubicacion));
  crearCelda(tr, dosLineas(conUnidad(e.cantidad, e.producto.unidad), dinero.format(e.valor)), 'num');

  const tdMinimo = crearCelda(tr, e.minimoEfectivo ? String(e.minimoEfectivo) : '—', 'num');
  if (e.minimo !== undefined && e.minimo !== null) {
    tdMinimo.dataset.tip = 'Mínimo propio de esta sucursal';
  }
  if (esPropietario) {
    const editar = crearBoton('Editar', () => abrirConfig(e), 'boton discreto mini');
    editar.setAttribute('aria-label', 'Editar mínimo y ubicación de ' + e.producto.nombre + ' en ' + e.sucursal.nombre);
    const lineaEditar = document.createElement('span');
    lineaEditar.className = 'sub';
    lineaEditar.appendChild(editar);
    tdMinimo.appendChild(lineaEditar);
  }

  crearCelda(tr, insigniaExistencia(e));

  const acciones = document.createElement('div');
  acciones.className = 'acciones';
  const nombre = e.producto.nombre + ' en ' + e.sucursal.nombre;

  acciones.appendChild(crearBotonIcono('entrada', 'Entrada', nombre, () => abrirMovimiento('entrada', e)));
  if (e.cantidad > 0) {
    acciones.appendChild(crearBotonIcono('salida', 'Salida', nombre, () => abrirMovimiento('salida', e)));
    acciones.appendChild(crearBotonIcono('traspaso', 'Traspasar', nombre, () => abrirMovimiento('traspaso', e)));
  }
  if (esPropietario) {
    acciones.appendChild(crearBotonIcono('ajuste', 'Ajustar', nombre, () => abrirMovimiento('ajuste', e)));
  }

  crearCelda(tr, acciones);
  return tr;
}

function pintarExistencias(r, silencioso) {
  if (!r || !r.ok) {
    Aviso.mostrar(r ? (r.datos.msg || 'No se pudieron cargar las existencias') : ERROR_RED);
    if (!silencioso) errorTabla(tablaExistencias, 6, 'No se pudieron cargar las existencias', $('contadorEx'));
    return;
  }
  const { datos, total, paginas } = r.datos;
  // Si la página quedó vacía, se regresa a la última que tenga datos
  if (!datos.length && paginaEx > 1 && paginas > 0) {
    paginaEx = paginas;
    cargarExistencias(silencioso);
    return;
  }
  tablaExistencias.replaceChildren(); // aquí desaparecen las filas fantasma
  for (const e of datos) tablaExistencias.appendChild(crearFilaExistencia(e));
  if (!total) filaVacia(tablaExistencias, 6, 'No hay existencias que coincidan');
  pintarPaginacion('Ex', paginaEx, paginas, total, total === 1 ? 'registro' : 'registros');
}

async function pedirExistencias(silencioso = false) {
  const params = new URLSearchParams({ pagina: paginaEx, limite: LIMITE });
  const f = formFiltroEx.elements;
  if (f.buscar.value.trim()) params.set('buscar', f.buscar.value.trim());
  for (const nombre of ['sucursalId', 'categoria', 'estado']) if (f[nombre].value) params.set(nombre, f[nombre].value);
  let r = null;
  try { r = await api('/api/inventario/existencias?' + params.toString()); } catch (error) { /* red */ }
  return () => pintarExistencias(r, silencioso);
}

// silencioso = true: refresca sin mostrar las filas fantasma
async function cargarExistencias(silencioso = false) {
  if (!silencioso) esqueletoExistencias();
  const pintar = await pedirExistencias(silencioso);
  pintar();
}

// ---------- Diálogo de mínimo y ubicación ----------
// Los errores de este diálogo salen en un globo junto al campo que se está corrigiendo

const minimoValido = (c) => c.value === '' || (Number.isInteger(Number(c.value)) && Number(c.value) >= 0 && Number(c.value) <= 100000);
const TEXTO_MINIMO = 'Escribe un número entero de 0 a 100,000, o déjalo vacío';

Globos.vincular(formConfig.elements.minimo, { valido: minimoValido, texto: TEXTO_MINIMO });

formConfig.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!existenciaConfig) return;
  const f = formConfig.elements;
  if (!Globos.validar([{ campo: f.minimo, valido: minimoValido, texto: TEXTO_MINIMO }])) return;

  const datos = {
    minimo: f.minimo.value === '' ? null : Number(f.minimo.value), // vacío = usar el del producto
    ubicacion: f.ubicacion.value.trim()
  };
  try {
    const r = await api('/api/inventario/existencias/' + existenciaConfig._id, 'PUT', datos);
    if (!r.ok) {
      Globos.mostrar(f.minimo, r.datos.msg || 'No se pudo guardar');
      return;
    }
    dialogoConfig.close();
    Aviso.mostrar('Mínimo y ubicación guardados');
    refrescar(pedirResumen, () => pedirExistencias(true));
  } catch (error) {
    Globos.mostrar(f.minimo, ERROR_RED);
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
    crearCelda(tr, dosLineas(fechaHora(m.createdAt), m.usuarioId ? m.usuarioId.nombre : ''));

  // Tipo (insignia) y motivo
  const movimiento = document.createElement('div');
  movimiento.className = 'tipo-movimiento';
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
    crearCelda(tr, origen + ' ➜ ' + destino);
    crearCelda(tr, dosLineas(origen + ': ' + m.existenciaAntes + ' ➜ ' + m.existenciaDespues,
      destino + ': ' + m.destinoAntes + ' ➜ ' + m.destinoDespues), 'num');
  } else {
    crearCelda(tr, origen);
    crearCelda(tr, m.existenciaAntes + ' ➜ ' + m.existenciaDespues, 'num');
  }

  let nota = m.nota || '';
  if (m.citaId) nota = 'Cita ' + horaLocal(m.citaId.inicio, m.sucursalId && m.sucursalId.zonaHoraria) + ' (' + m.citaId.motivo + ')' + (nota ? ' - ' + nota : '');
  if (m.tipo === 'entrada' && m.costoUnitario !== undefined) nota = dinero.format(m.costoUnitario) + ' c/u' + (nota ? ' - ' + nota : '');
  crearCelda(tr, nota || '—');
  return tr;
}

function pintarMovimientos(r, silencioso) {
  if (!r || !r.ok) {
    Aviso.mostrar(r ? (r.datos.msg || 'No se pudo cargar el historial') : ERROR_RED);
    if (!silencioso) errorTabla(tablaMovimientos, 7, 'No se pudo cargar el historial', $('contadorMov'));
    return;
  }
  const { datos, total, paginas } = r.datos;
  if (!datos.length && paginaMov > 1 && paginas > 0) {
    paginaMov = paginas;
    cargarMovimientos(silencioso);
    return;
  }
  tablaMovimientos.replaceChildren(); // aquí desaparecen las filas fantasma
  for (const m of datos) tablaMovimientos.appendChild(crearFilaMovimiento(m));
  if (!total) filaVacia(tablaMovimientos, 7, 'No hay movimientos que coincidan');
  pintarPaginacion('Mov', paginaMov, paginas, total, total === 1 ? 'movimiento' : 'movimientos');
}

async function pedirMovimientos(silencioso = false) {
  const params = new URLSearchParams({ pagina: paginaMov, limite: LIMITE });
  const f = formFiltroMov.elements;
  for (const nombre of ['tipo', 'sucursalId', 'desde', 'hasta']) if (f[nombre].value) params.set(nombre, f[nombre].value);
  if (productoHistorial) params.set('productoId', productoHistorial._id);
  let r = null;
  try { r = await api('/api/inventario/movimientos?' + params.toString()); } catch (error) { /* red */ }
  return () => pintarMovimientos(r, silencioso);
}

async function cargarMovimientos(silencioso = false) {
  if (!silencioso) esqueletoMovimientos();
  const pintar = await pedirMovimientos(silencioso);
  pintar();
}

// ---------- Eventos ----------

$('selectorTipo').addEventListener('change', ajustarFormulario);
campos.motivo.addEventListener('change', revisarCampoCita);
campos.sucursalId.addEventListener('change', () => {
  mostrarExistenciaActual();
  revisarCampoCita();
});
campos.productoId.addEventListener('change', mostrarExistenciaActual);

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
  const f = formFiltroMov.elements;
  const fechasValidas = Globos.validar([{
    campo: f.hasta,
    valido: (c) => !f.desde.value || !c.value || c.value >= f.desde.value,
    texto: 'La fecha final debe ser igual o posterior a la inicial'
  }]);
  if (!fechasValidas) return;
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
  // Los catálogos y las tres secciones se piden a la vez...
  const [, , pintarResumenInicial, pintarExistenciasInicial, pintarMovimientosInicial] = await Promise.all([
    cargarSucursales(),
    cargarCategorias(),
    pedirResumen(),
    pedirExistencias(),
    pedirMovimientos()
  ]);
  // ...y se pintan en el mismo instante: las filas fantasma desaparecen juntas
  pintarResumenInicial();
  pintarExistenciasInicial();
  pintarMovimientosInicial();
  buscarProductos(); // deja lista la lista de productos del diálogo
}

if (sesion) {
  iniciarEncabezado(sesion);
  iniciar();
}