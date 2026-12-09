const sesion = validarAcceso();
const idPaciente = new URLSearchParams(window.location.search).get('id');
const idValido = /^[0-9a-fA-F]{24}$/.test(idPaciente || '');
if (sesion && !idValido) window.location.replace('pacientes.html');
const puedeUsar = sesion && idValido;

const TIPOS = { cargo: 'Cargo', pago: 'Pago', ajuste: 'Ajuste' };
const METODOS = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };
// Tono e ícono de la insignia de cada tipo (crearInsignia en ui.js)
const INSIGNIA_TIPO = {
  cargo: ['info', 'salida'],
  pago: ['ok', 'entrada'],
  ajuste: ['neutra', 'ajuste']
};
const COLUMNAS = 8;

const tabla = $('tabla');
const contador = $('contador');
const formFiltro = $('formFiltro');
const btnCargo = $('btnCargo');
const btnPago = $('btnPago');
const btnAjuste = $('btnAjuste');
const dialogoCargo = $('dialogoCargo');
const dialogoPago = $('dialogoPago');
const dialogoAjuste = $('dialogoAjuste');
const formCargo = $('formCargo');
const formPago = $('formPago');
const formAjuste = $('formAjuste');

let pagina = 1;
let corrigiendo = null; // movimiento al que se liga el ajuste

// ---------- Formato ----------

// Fecha y hora en la zona de la sucursal del movimiento
function fechaHora(iso, zona) {
  const opciones = { dateStyle: 'medium', timeStyle: 'short' };
  try {
    return new Date(iso).toLocaleString('es-MX', { ...opciones, timeZone: zona || undefined });
  } catch (e) {
    return new Date(iso).toLocaleString('es-MX', opciones);
  }
}

const mensajeError = (r, porDefecto) => (r && r.datos && r.datos.msg) || porDefecto;

// ---------- Esqueletos de carga ----------

const FILAS_ESQUELETO = 6;
const COLUMNAS_ESQUELETO = [
  { ancho: 7 },                                                 // Fecha
  { ancho: 4.5 },                                               // Folio
  { ancho: 5, lineas: 2 },                                      // Tipo
  { ancho: 9 },                                                 // Concepto
  { ancho: 6 },                                                 // Sucursal
  { ancho: 4.5, clase: 'num' },                                 // Monto
  { ancho: 4.5, clase: 'num' },                                 // Saldo después
  { circulos: 2 }                                               // Acciones
];

function mostrarEsqueleto() {
  Esqueleto.tabla(tabla, FILAS_ESQUELETO, COLUMNAS_ESQUELETO);
  Esqueleto.texto(contador);
}

function mostrarErrorTabla(texto) {
  tabla.replaceChildren();
  contador.textContent = '';
  filaVacia(tabla, COLUMNAS, texto);
}

if (puedeUsar) mostrarEsqueleto(); // desde el primer momento, antes de pedir nada al servidor

// ---------- Validación con globos (ui.js) ----------

const hayValor = (c) => c.value !== '';
const hayTexto = (c) => c.value.trim() !== '';
const montoValido = (c) => c.value !== '' && Number(c.value) >= 0.01 && Number(c.value) <= 1000000;
const TEXTO_MONTO = 'Escribe un monto de $0.01 a $1,000,000';
const TEXTO_SUCURSAL = 'Elige una sucursal (si no hay, el propietario debe registrar una)';

// Un ajuste ligado a un movimiento no puede pasar del monto de ese movimiento
const montoAjusteValido = (c) => montoValido(c) && (!corrigiendo || Number(c.value) <= corrigiendo.monto);
const textoMontoAjuste = (c) => (montoValido(c) && corrigiendo
  ? 'El ajuste no puede pasar de ' + dinero.format(corrigiendo.monto)
  : TEXTO_MONTO);

const REGLAS_CARGO = [
  { campo: formCargo.elements.sucursalId, valido: hayValor, texto: TEXTO_SUCURSAL },
  { campo: formCargo.elements.concepto, valido: hayTexto, texto: 'Escribe el concepto del cargo' },
  { campo: formCargo.elements.monto, valido: montoValido, texto: TEXTO_MONTO }
];

const REGLAS_PAGO = [
  { campo: formPago.elements.sucursalId, valido: hayValor, texto: TEXTO_SUCURSAL },
  { campo: formPago.elements.monto, valido: montoValido, texto: TEXTO_MONTO },
  { campo: formPago.elements.concepto, valido: hayTexto, texto: 'Escribe el concepto del pago' }
];

// La sucursal solo se pide cuando el ajuste no corrige un movimiento (toma la de ese movimiento)
const REGLAS_AJUSTE = () => [
  ...(corrigiendo ? [] : [{ campo: formAjuste.elements.sucursalId, valido: hayValor, texto: TEXTO_SUCURSAL }]),
  { campo: formAjuste.elements.monto, valido: montoAjusteValido, texto: textoMontoAjuste },
  { campo: formAjuste.elements.motivo, valido: hayTexto, texto: 'Escribe el motivo del ajuste' }
];

for (const regla of [...REGLAS_CARGO, ...REGLAS_PAGO, ...REGLAS_AJUSTE()]) {
  Globos.vincular(regla.campo, { valido: regla.valido, texto: regla.texto });
}

function ocultarGlobos(reglas) {
  for (const regla of reglas) Globos.ocultar(regla.campo);
}

const todosLosGlobos = () => [...REGLAS_CARGO, ...REGLAS_PAGO, ...REGLAS_AJUSTE()];
dialogoCargo.addEventListener('close', () => ocultarGlobos(REGLAS_CARGO));
dialogoPago.addEventListener('close', () => ocultarGlobos(REGLAS_PAGO));
dialogoAjuste.addEventListener('close', () => {
  corrigiendo = null;
  ocultarGlobos(todosLosGlobos());
});

// Cualquier botón con data-cerrar cierra su diálogo
for (const boton of document.querySelectorAll('[data-cerrar]')) {
  boton.addEventListener('click', () => $(boton.dataset.cerrar).close());
}

// ---------- Datos de la cuenta ----------

// Devuelve true si la cuenta cargó
async function cargarCuenta() {
  try {
    const r = await api('/api/cuentas/' + idPaciente);
    if (!r.ok) {
      Aviso.mostrar(mensajeError(r, 'No se pudo cargar la cuenta'));
      sinDatoCuenta();
      return false;
    }
    const p = r.datos.paciente;
    $('datosPaciente').textContent = [p.nombre + ' ' + p.apellidos, p.telefono].filter(Boolean).join(' · ');
    $('saldo').textContent = dinero.format(r.datos.saldo);
    // Un paciente desactivado ya no recibe cargos nuevos
    btnCargo.disabled = !p.activo;
    $('avisoPaciente').hidden = !!p.activo;
    return true;
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
    sinDatoCuenta();
    return false;
  }
}

// Si la cuenta no pudo cargar, los esqueletos no se quedan para siempre
function sinDatoCuenta() {
  if ($('saldo').querySelector('.skeleton')) $('saldo').textContent = '—';
  if ($('datosPaciente').querySelector('.skeleton')) $('datosPaciente').textContent = '';
}

async function cargarSucursales() {
  try {
    const r = await api('/api/sucursales?activo=true');
    const lista = r.ok && Array.isArray(r.datos) ? r.datos : [];
    const opciones = lista.map((s) => ({ valor: s._id, texto: s.nombre }));
    for (const select of document.querySelectorAll('.selSucursal')) {
      llenarSelect(select, opciones, opciones.length ? '' : 'No hay sucursales activas');
    }
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
  }
}

// ---------- Historial ----------

function insigniaTipo(m) {
  const [tono, icono] = INSIGNIA_TIPO[m.tipo] || ['neutra', 'neutra'];
  const tipo = document.createElement('div');
  tipo.className = 'tipo-cuenta';
  tipo.appendChild(crearInsignia(TIPOS[m.tipo] || m.tipo, tono, icono));

  let detalle = '';
  if (m.tipo === 'pago') detalle = METODOS[m.metodo] || m.metodo;
  if (m.tipo === 'ajuste') detalle = m.sentido === 'aumenta' ? 'Aumenta el saldo' : 'Disminuye el saldo';

  if (detalle) {
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = detalle;
    tipo.appendChild(sub);
  }

  return tipo;
}

function celdaConcepto(texto) {
  const concepto = String(texto ?? '').trim();
  const caracteres = Array.from(concepto);
  const limite = 70;
  if (caracteres.length <= limite) return concepto || '—';

  const recorte = document.createElement('span');
  recorte.textContent = caracteres.slice(0, limite).join('').trimEnd() + '…';
  recorte.dataset.tip = concepto;
  recorte.tabIndex = 0;
  return recorte;
}

// Comprobante del movimiento
const dialogoComprobante = $('dialogoComprobante');
const comprobanteEstado = $('comprobanteEstado');
const comprobanteCuerpo = $('comprobanteCuerpo');
const comprobanteDatos = $('comprobanteDatos');
const imprimirComprobante = $('imprimirComprobante');
let solicitudComprobante = 0;

function agregarDatoComprobante(etiqueta, valor) {
  const dt = document.createElement('dt');
  dt.textContent = etiqueta;

  const dd = document.createElement('dd');
  dd.textContent = valor ?? '—';

  comprobanteDatos.append(dt, dd);
}

async function abrirComprobante(movimiento) {
  if (dialogoComprobante.open) return;

  const solicitud = ++solicitudComprobante;
  const vigente = () => dialogoComprobante.open && solicitud === solicitudComprobante;

  $('comprobanteFolio').textContent = movimiento.folio || '';
  $('comprobanteMonto').textContent = '';
  comprobanteDatos.replaceChildren();
  comprobanteCuerpo.hidden = true;
  imprimirComprobante.disabled = true;
  comprobanteEstado.classList.add('cargando');
  comprobanteEstado.textContent = 'Cargando comprobante…';
  comprobanteEstado.hidden = false;
  dialogoComprobante.showModal();

  try {
    const url = '/api/cuentas/' + encodeURIComponent(idPaciente)
      + '/movimientos/' + encodeURIComponent(movimiento._id);
    const r = await api(url);
    if (!vigente()) return;

    if (!r.ok) {
      comprobanteEstado.textContent = mensajeError(r, 'No se pudo cargar el comprobante');
      return;
    }

    const { movimiento: m, paciente, saldoActual } = r.datos;
    $('comprobanteFolio').textContent = m.folio;
    $('comprobanteMonto').textContent = dinero.format(m.monto);

    agregarDatoComprobante('Tipo', TIPOS[m.tipo] || m.tipo);
    agregarDatoComprobante('Fecha', fechaHora(m.fecha, m.sucursalId?.zonaHoraria));
    agregarDatoComprobante('Paciente', [paciente?.nombre, paciente?.apellidos].filter(Boolean).join(' ') || '—');
    agregarDatoComprobante('Sucursal', m.sucursalId?.nombre);
    agregarDatoComprobante(m.tipo === 'ajuste' ? 'Motivo' : 'Concepto', m.concepto);

    if (m.tipo === 'pago') {
      agregarDatoComprobante('Método de pago', METODOS[m.metodo] || m.metodo);
    }

    if (m.tipo === 'ajuste') {
      agregarDatoComprobante('Efecto en el saldo', m.sentido === 'aumenta' ? 'Aumenta' : 'Disminuye');
    }

    agregarDatoComprobante('Saldo después del movimiento', dinero.format(m.saldoDespues));
    agregarDatoComprobante('Saldo actual', dinero.format(saldoActual));

    if (m.referenciaId?.folio) {
      agregarDatoComprobante('Corrige el movimiento', m.referenciaId.folio);
    }

    if (m.registradoPor?.nombre) {
      agregarDatoComprobante('Registrado por', m.registradoPor.nombre);
    }

    comprobanteEstado.hidden = true;
    comprobanteCuerpo.hidden = false;
    imprimirComprobante.disabled = false;
  } catch {
    if (vigente()) comprobanteEstado.textContent = ERROR_RED;
  } finally {
    if (vigente()) comprobanteEstado.classList.remove('cargando');
  }
}

imprimirComprobante.addEventListener('click', () => window.print());

function crearFila(m) {
  const tr = document.createElement('tr');
  const zona = m.sucursalId && m.sucursalId.zonaHoraria;

  crearCelda(tr, fechaHora(m.fecha, zona));
  crearCelda(tr, m.folio);
  crearCelda(tr, insigniaTipo(m));
  crearCelda(tr, celdaConcepto(m.concepto));
  crearCelda(tr, (m.sucursalId && m.sucursalId.nombre) || '—');

  const bajaSaldo = m.tipo === 'pago' || (m.tipo === 'ajuste' && m.sentido === 'disminuye');
  crearCelda(tr, (bajaSaldo ? '−' : '+') + dinero.format(m.monto), bajaSaldo ? 'num baja-saldo' : 'num');
  crearCelda(tr, dinero.format(m.saldoDespues), 'num');

  const acciones = document.createElement('div');
  acciones.className = 'acciones';
  const comprobante = crearBotonIcono('comprobante', 'Comprobante', m.folio, () => abrirComprobante(m));
  comprobante.setAttribute('aria-haspopup', 'dialog');
  acciones.appendChild(comprobante);
  // Un cargo o un pago se corrige con un ajuste; los ajustes no se corrigen
  if (m.tipo !== 'ajuste') {
    acciones.appendChild(crearBotonIcono('corregir', 'Corregir', m.tipo + ' ' + m.folio, () => abrirAjuste(m)));
  }
  crearCelda(tr, acciones);
  return tr;
}

// silencioso = true: refresca sin mostrar las filas fantasma (por ejemplo, tras registrar algo)
async function cargarHistorial(silencioso = false) {
  if (!silencioso) mostrarEsqueleto();
  try {
    const params = new URLSearchParams({ pagina, limite: LIMITE });
    // Los días del filtro son los del navegador, no los de UTC
    try { params.set('zona', Intl.DateTimeFormat().resolvedOptions().timeZone); } catch (e) { /* se usa la zona por defecto */ }
    const f = formFiltro.elements;
    for (const nombre of ['tipo', 'desde', 'hasta']) if (f[nombre].value) params.set(nombre, f[nombre].value);

    const r = await api('/api/cuentas/' + idPaciente + '/movimientos?' + params.toString());
    if (!r.ok) {
      Aviso.mostrar(mensajeError(r, 'No se pudo cargar el historial'));
      if (!silencioso) mostrarErrorTabla('No se pudo cargar el historial');
      return;
    }
    const { datos, total, paginas } = r.datos;
    // Si la página quedó vacía, se regresa a la última que tenga datos
    if (!datos.length && pagina > 1 && paginas > 0) {
      pagina = paginas;
      return cargarHistorial(silencioso);
    }

    tabla.replaceChildren(); // aquí desaparecen las filas fantasma
    for (const m of datos) tabla.appendChild(crearFila(m));
    if (!total) filaVacia(tabla, COLUMNAS, 'Sin movimientos');
    pintarPaginacion('', pagina, Math.max(paginas, 1), total, total === 1 ? 'movimiento' : 'movimientos');
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
    if (!silencioso) mostrarErrorTabla('No se pudo cargar el historial');
  }
}

// ---------- Registrar cargo, pago y ajuste ----------

function abrirCargo() {
  formCargo.reset();
  ocultarGlobos(REGLAS_CARGO);
  dialogoCargo.showModal();
  Globos.enfocar(formCargo.elements.concepto);
}

function abrirPago() {
  formPago.reset(); // el concepto vuelve a "Abono"
  ocultarGlobos(REGLAS_PAGO);
  dialogoPago.showModal();
  Globos.enfocar(formPago.elements.monto);
}

// Sin argumento: ajuste libre (pide sucursal). Con un movimiento: queda ligado a él y toma su sucursal
function abrirAjuste(m = null) {
  formAjuste.reset();
  corrigiendo = m;
  if (m) {
    formAjuste.elements.sentido.value = m.tipo === 'pago' ? 'aumenta' : 'disminuye';
    formAjuste.elements.monto.value = String(m.monto);
  }
  mostrarModoAjuste();
  dialogoAjuste.showModal();
  Globos.enfocar(m ? formAjuste.elements.motivo : formAjuste.elements.monto);
}

function mostrarModoAjuste() {
  $('correccion').hidden = !corrigiendo;
  $('campoSucursalAjuste').hidden = !!corrigiendo;
  $('tituloAjuste').textContent = corrigiendo ? 'Corregir movimiento' : 'Nuevo ajuste';
  $('textoCorreccion').textContent = corrigiendo
    ? 'Corrigiendo ' + (TIPOS[corrigiendo.tipo] || corrigiendo.tipo).toLowerCase() + ' ' + corrigiendo.folio + ' por '
      + dinero.format(corrigiendo.monto) + ' (el ajuste no puede pasar de ese monto)'
    : '';
}

// Envía un formulario: evita el doble clic y deja el diálogo abierto si algo falla
async function enviar(dialogo, form, url, cuerpo) {
  const boton = form.querySelector('button[type="submit"]');
  boton.disabled = true;
  Aviso.cargando('Registrando…');
  try {
    const r = await api(url, 'POST', cuerpo);
    if (!r.ok) {
      Aviso.mostrar(mensajeError(r, 'No se pudo registrar')); // el diálogo sigue abierto para corregir
      return;
    }
    dialogo.close();
    Aviso.mostrar('Registrado: ' + r.datos.movimiento.folio + '. Saldo: ' + dinero.format(r.datos.saldo));
    pagina = 1;
    cargarCuenta();
    cargarHistorial(true);
  } catch (error) {
    Aviso.mostrar(ERROR_RED);
  } finally {
    boton.disabled = false;
  }
}

formCargo.addEventListener('submit', (evento) => {
  evento.preventDefault();
  if (!Globos.validar(REGLAS_CARGO)) return;
  const f = formCargo.elements;
  enviar(dialogoCargo, formCargo, '/api/cuentas/' + idPaciente + '/cargos',
    { sucursalId: f.sucursalId.value, concepto: f.concepto.value.trim(), monto: Number(f.monto.value) });
});

formPago.addEventListener('submit', (evento) => {
  evento.preventDefault();
  if (!Globos.validar(REGLAS_PAGO)) return;
  const f = formPago.elements;
  enviar(dialogoPago, formPago, '/api/cuentas/' + idPaciente + '/pagos',
    { sucursalId: f.sucursalId.value, monto: Number(f.monto.value), metodo: f.metodo.value, concepto: f.concepto.value.trim() });
});

formAjuste.addEventListener('submit', (evento) => {
  evento.preventDefault();
  if (!Globos.validar(REGLAS_AJUSTE())) return;
  const f = formAjuste.elements;
  const cuerpo = { sentido: f.sentido.value, monto: Number(f.monto.value), motivo: f.motivo.value.trim() };
  if (corrigiendo) cuerpo.movimientoId = corrigiendo._id;
  else cuerpo.sucursalId = f.sucursalId.value;
  enviar(dialogoAjuste, formAjuste, '/api/cuentas/' + idPaciente + '/ajustes', cuerpo);
});

// ---------- Eventos ----------

btnCargo.addEventListener('click', abrirCargo);
btnPago.addEventListener('click', abrirPago);
btnAjuste.addEventListener('click', () => abrirAjuste());
$('btnQuitarCorreccion').addEventListener('click', () => {
  corrigiendo = null;
  mostrarModoAjuste();
  Globos.ocultar(formAjuste.elements.monto);
});

// Los filtros se aplican solos al cambiar cualquier opción
formFiltro.addEventListener('change', () => {
  const f = formFiltro.elements;
  if (f.desde.value && f.hasta.value && f.hasta.value < f.desde.value) {
    Globos.mostrar(f.hasta, 'La fecha final debe ser igual o posterior a la inicial');
    return;
  }
  Globos.ocultar(f.hasta);
  pagina = 1;
  cargarHistorial();
});
formFiltro.addEventListener('submit', (e) => e.preventDefault());
formFiltro.elements.hasta.addEventListener('blur', () => Globos.ocultar(formFiltro.elements.hasta));

$('btnAnterior').addEventListener('click', () => { if (pagina > 1) { pagina--; cargarHistorial(); } });
$('btnSiguiente').addEventListener('click', () => { pagina++; cargarHistorial(); });

async function iniciar() {
  cargarSucursales();
  const ok = await cargarCuenta();
  if (ok) cargarHistorial();
  else mostrarErrorTabla('No se pudo cargar la cuenta');
}

if (puedeUsar) {
  iniciarEncabezado(sesion);
  iniciar();
}
