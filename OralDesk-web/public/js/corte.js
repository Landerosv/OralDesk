const sesion = validarAcceso();
const METODOS = {
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia'
};

const selectSucursal = $('selSucursal');
const campoFecha = $('fecha');
const formCierre = $('formCierre');
const btnCerrar = $('btnCerrar');
const btnImprimir = $('btnImprimir');
const ayudaCorrecciones = $('ayudaCorrecciones');
const panelDia = $('panelDia');
const historial = $('cuerpoHistorial');
const btnAnterior = $('btnAnteriorHistorial');
const btnSiguiente = $('btnSiguienteHistorial');

let sucursales = [];
let vista = null;
let turnoDia = 0;
let pagina = 1;
let paginas = 1;
let turnoHistorial = 0;
let cerrando = false;

const mensajeError = (r, texto) => r ? (r.datos?.msg || texto) : ERROR_RED;

async function pedir(url, ...args) {
  try {
    return await api(url, ...args);
  } catch {
    return null;
  }
}

function hoyEn(zona) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
  } catch {
    return new Date().toLocaleDateString('en-CA');
  }
}

function mostrarFechaHoy(iso) {
  const fecha = $('hoyCorte');
  fecha.dateTime = iso;
  fecha.textContent = new Intl.DateTimeFormat('es-MX', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
  }).format(new Date(iso + 'T00:00:00Z'));
}

const avisoCorrecciones = document.createElement('div');
avisoCorrecciones.className = 'tip tip-correcciones noimprimir';
avisoCorrecciones.setAttribute('role', 'tooltip');
avisoCorrecciones.setAttribute('popover', 'manual');
avisoCorrecciones.hidden = true;
avisoCorrecciones.textContent = ayudaCorrecciones.dataset.tip;
document.body.appendChild(avisoCorrecciones);

let temporizadorAyuda;

function ocultarAyudaCorrecciones() {
  if (avisoCorrecciones.hidden) return;
  clearTimeout(temporizadorAyuda);
  avisoCorrecciones.hidePopover?.();
  avisoCorrecciones.hidden = true;
  avisoCorrecciones.classList.remove('visible');
}

function mostrarAyudaCorrecciones() {
  requestAnimationFrame(() => {
    if (panelDia.hasAttribute('aria-busy') || document.querySelector('#tipGlobal.visible')) return;

    const { left, top, width, height, bottom } = ayudaCorrecciones.getBoundingClientRect();
    const centro = document.elementFromPoint(left + width / 2, top + height / 2);
    if (!ayudaCorrecciones.contains(centro)) return;

    ocultarAyudaCorrecciones();
    avisoCorrecciones.hidden = false;
    avisoCorrecciones.showPopover?.();

    const caja = avisoCorrecciones.getBoundingClientRect();
    const arriba = top >= caja.height + 16;
    const x = Math.max(8, Math.min(left + (width - caja.width) / 2, innerWidth - caja.width - 8));

    avisoCorrecciones.style.left = x + 'px';
    avisoCorrecciones.style.top = (arriba ? top - caja.height - 8 : bottom + 8) + 'px';
    avisoCorrecciones.dataset.lado = arriba ? 'arriba' : 'abajo';
    avisoCorrecciones.classList.add('visible');
    temporizadorAyuda = setTimeout(ocultarAyudaCorrecciones, 4500);
  });
}

function pintarDia(datos) {
  const cerrado = datos.cerrado;
  const corte = cerrado ? datos.corte : datos;

  mostrarFechaHoy(datos.hoy || hoyEn(datos.sucursal.zonaHoraria));
  $('titulo').textContent = datos.sucursal.nombre + ' · ' + datos.fecha;
  $('estado').replaceChildren(cerrado
    ? crearInsignia('Cerrado', 'ok')
    : crearInsignia('Abierto', 'info', 'neutra'));

  const datosCierre = $('datosCierre');
  datosCierre.hidden = !cerrado;
  if (cerrado) {
    const fechaCierre = new Date(corte.cerradoEn).toLocaleString('es-MX', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: datos.sucursal.zonaHoraria || undefined
    });
    const quien = corte.cerradoPor?.nombre ? ' por ' + corte.cerradoPor.nombre : '';

    $('folioCierre').textContent = 'Folio ' + corte.folio;
    $('registroCierre').textContent = ' · ' + fechaCierre + quien;
  }

  const notas = cerrado ? corte.notas : '';
  $('notasCorte').textContent = notas ? 'Notas: ' + notas : '';
  $('notasCorte').hidden = !notas;

  const cuerpo = $('cuerpo');
  cuerpo.replaceChildren();
  let pagos = 0;
  let correcciones = 0;

  for (const m of corte.porMetodo) {
    const fila = cuerpo.insertRow();

    crearCelda(fila, METODOS[m.metodo] || m.metodo);
    crearCelda(fila, dinero.format(m.pagos) + ' (' + m.numPagos + ')', 'num');
    crearCelda(fila, m.numCorrecciones
      ? '−' + dinero.format(m.correcciones) + ' (' + m.numCorrecciones + ')'
      : dinero.format(0), 'num');
    crearCelda(fila, dinero.format(m.neto), 'num');

    pagos += Number(m.pagos);
    correcciones += Number(m.correcciones);
  }

  $('totPagos').textContent = dinero.format(pagos);
  $('totCorrecciones').textContent = (correcciones ? '−' : '') + dinero.format(correcciones);
  $('total').textContent = dinero.format(corte.total);

  vista = { sucursalId: datos.sucursal._id, fecha: datos.fecha, total: corte.total, cerrado };
  formCierre.hidden = cerrado;
  btnCerrar.disabled = cerrando;
  btnImprimir.hidden = !cerrado;
  btnImprimir.disabled = false;
  $('seleccionCorte').hidden = false;
  $('detalle').hidden = false;
  mostrarAyudaCorrecciones();
}

function crearEsqueletoCierre() {
  const bloque = document.createElement('div');
  const campo = document.createElement('div');

  bloque.className = 'corte-cierre noimprimir';
  bloque.setAttribute('aria-hidden', 'true');
  bloque.hidden = true;
  campo.className = 'campo';

  campo.append(Esqueleto.barra('7rem'), Esqueleto.barra('100%', '2.65rem'));
  bloque.append(campo, Esqueleto.barra('11rem', '2.5rem', 'skeleton-pastilla'));
  formCierre.before(bloque);

  return bloque;
}

const esqueletoCierre = crearEsqueletoCierre();

function mostrarEsqueletoDia() {
  ocultarAyudaCorrecciones();
  if (ayudaCorrecciones.hasAttribute('aria-describedby')) Tip.ocultar();

  panelDia.setAttribute('aria-busy', 'true');
  Esqueleto.texto($('titulo'), '10rem');
  $('estado').replaceChildren(Esqueleto.barra('5rem', '1.4rem', 'skeleton-pastilla'));

  Esqueleto.tabla($('cuerpo'), 3, [
    { ancho: 7 },
    { ancho: 5, clase: 'num' },
    { ancho: 5, clase: 'num' },
    { ancho: 5, clase: 'num' }
  ]);

  for (const id of ['totPagos', 'totCorrecciones', 'total']) {
    Esqueleto.texto($(id), '5rem');
  }

  $('datosCierre').hidden = true;
  $('notasCorte').hidden = true;
  $('mensajeDia').hidden = true;
  formCierre.hidden = true;
  btnImprimir.hidden = true;
  esqueletoCierre.hidden = false;
  $('seleccionCorte').hidden = false;
  $('detalle').hidden = false;
}

function terminarEsqueletoDia() {
  esqueletoCierre.hidden = true;
  panelDia.removeAttribute('aria-busy');
}

function mostrarErrorDia(texto) {
  $('seleccionCorte').hidden = true;
  $('detalle').hidden = true;
  $('mensajeDia').textContent = texto;
  $('mensajeDia').hidden = false;
}

async function prepararDia() {
  const turno = ++turnoDia;
  vista = null;
  btnCerrar.disabled = true;
  btnImprimir.disabled = true;
  if (!panelDia.hasAttribute('aria-busy')) mostrarEsqueletoDia();

  const sucursal = sucursales.find((s) => s._id === selectSucursal.value);
  const params = new URLSearchParams({ sucursalId: selectSucursal.value });
  if (campoFecha.value) params.set('fecha', campoFecha.value);
  const r = sucursal ? await pedir('/api/cortes/dia?' + params) : null;

  return () => {
    if (turno !== turnoDia) return;
    terminarEsqueletoDia();

    if (!r?.ok) {
      mostrarErrorDia(sucursal ? mensajeError(r, 'No se pudo cargar el día') : 'Elige una sucursal');
      return;
    }

    campoFecha.value = r.datos.fecha;
    campoFecha.max = r.datos.hoy;
    pintarDia(r.datos);
  };
}

async function verDia() {
  const pintar = await prepararDia();
  pintar();
}

function filaHistorial(corte) {
  const fila = document.createElement('tr');

  crearCelda(fila, corte.fecha);
  crearCelda(fila, corte.folio);
  crearCelda(fila, corte.sucursalId?.nombre || '—');
  crearCelda(fila, dinero.format(corte.total), 'num');
  crearCelda(fila, corte.cerradoPor?.nombre || '—');
  crearCelda(fila, crearBoton('Ver', () => {
    if (corte.sucursalId?._id) selectSucursal.value = corte.sucursalId._id;
    campoFecha.value = corte.fecha;
    verDia();
    desplazarA(panelDia);
  }));

  return fila;
}

function mostrarEsqueletoHistorial() {
  Esqueleto.tabla(historial, 5, [
    { ancho: 5 },
    { ancho: 7 },
    { ancho: 9 },
    { ancho: 5, clase: 'num' },
    { ancho: 8 },
    { ancho: 3 }
  ]);
  Esqueleto.texto($('contadorHistorial'));
}

async function prepararHistorial(solicitada = 1) {
  const turno = ++turnoHistorial;
  historial.setAttribute('aria-busy', 'true');
  btnAnterior.disabled = btnSiguiente.disabled = true;

  const params = new URLSearchParams({ pagina: solicitada, limite: 10 });
  const r = await pedir('/api/cortes?' + params);

  return () => {
    if (turno !== turnoHistorial) return;

    if (r?.ok) {
      const { datos, total } = r.datos;
      pagina = Number(r.datos.pagina) || solicitada;
      paginas = Math.max(Number(r.datos.paginas) || 1, 1);
      historial.replaceChildren(...datos.map(filaHistorial));

      if (!datos.length) filaVacia(historial, 6, 'Todavía no hay cortes cerrados');
      pintarPaginacion('Historial', pagina, paginas, total, total === 1 ? 'corte' : 'cortes');
    } else {
      const texto = mensajeError(r, 'No se pudo cargar el historial');
      if (historial.querySelector('.esqueleto-fila')) {
        historial.replaceChildren();
        $('contadorHistorial').textContent = '';
        filaVacia(historial, 6, texto);
      } else {
        Aviso.mostrar(texto);
      }
    }

    historial.removeAttribute('aria-busy');
    btnAnterior.disabled = pagina <= 1;
    btnSiguiente.disabled = pagina >= paginas;
  };
}

async function cargarHistorial(solicitada) {
  const pintar = await prepararHistorial(solicitada);
  pintar();
}

async function pintarTablas(resumen, registros) {
  const [pintarResumen, pintarHistorial] = await Promise.all([resumen, registros]);
  pintarResumen?.();
  pintarHistorial();
}

formCierre.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!vista || vista.cerrado || cerrando) return;

  const corte = vista;
  const cuerpo = {
    sucursalId: corte.sucursalId,
    fecha: corte.fecha,
    totalConfirmado: corte.total
  };
  const notas = formCierre.elements.notas.value.trim();
  if (notas) cuerpo.notas = notas;

  cerrando = true;
  btnCerrar.disabled = true;
  try {
    const aceptado = await confirmar(
      'Vas a cerrar la caja del ' + corte.fecha + ' con un total de ' + dinero.format(corte.total)
        + '. Después no se podrá modificar y ese día ya no admite pagos ni ajustes en esta sucursal.',
      { titulo: 'Cerrar corte del día', aceptar: 'Cerrar corte' }
    );
    if (!aceptado || vista !== corte) return;

    Aviso.cargando('Cerrando corte…');
    const r = await pedir('/api/cortes', 'POST', cuerpo);

    if (!r?.ok) {
      if (r?.status === 409 && vista === corte) await verDia();
      Aviso.mostrar(mensajeError(r, 'No se pudo cerrar el corte'));
      return;
    }

    formCierre.reset();
    Aviso.mostrar('Corte cerrado: ' + r.datos.folio);
    await pintarTablas(vista === corte ? prepararDia() : null, prepararHistorial(1));
  } finally {
    cerrando = false;
    btnCerrar.disabled = !vista || vista.cerrado;
  }
});

selectSucursal.addEventListener('change', () => {
  const sucursal = sucursales.find((s) => s._id === selectSucursal.value);
  if (sucursal) campoFecha.value = hoyEn(sucursal.zonaHoraria);
  verDia();
});

campoFecha.addEventListener('change', verDia);
btnImprimir.addEventListener('click', () => window.print());
btnAnterior.addEventListener('click', () => cargarHistorial(pagina - 1));
btnSiguiente.addEventListener('click', () => cargarHistorial(pagina + 1));

ayudaCorrecciones.addEventListener('click', mostrarAyudaCorrecciones);
document.addEventListener('mouseover', (evento) => {
  if (evento.target instanceof Element && evento.target.closest('[data-tip]')) {
    ocultarAyudaCorrecciones();
  }
});
document.addEventListener('focusin', ocultarAyudaCorrecciones);
document.addEventListener('pointerdown', ocultarAyudaCorrecciones);
document.addEventListener('keydown', (evento) => {
  if (evento.key === 'Escape') ocultarAyudaCorrecciones();
});
window.addEventListener('scroll', ocultarAyudaCorrecciones, true);
window.addEventListener('resize', ocultarAyudaCorrecciones);

async function prepararDiaInicial() {
  const r = await pedir('/api/sucursales?activo=true');
  sucursales = r?.ok && Array.isArray(r.datos) ? r.datos : [];

  if (!sucursales.length) {
    const texto = r?.ok ? 'No hay sucursales activas' : mensajeError(r, 'No se pudieron cargar las sucursales');
    return () => {
      llenarSelect(selectSucursal, [], texto);
      terminarEsqueletoDia();
      mostrarErrorDia(texto);
    };
  }

  llenarSelect(selectSucursal, sucursales.map((s) => ({ valor: s._id, texto: s.nombre })));
  campoFecha.value = hoyEn(sucursales[0].zonaHoraria);
  const pintar = await prepararDia();

  return () => {
    pintar();
    selectSucursal.disabled = campoFecha.disabled = false;
  };
}

if (sesion) {
  iniciarEncabezado(sesion);
  mostrarFechaHoy(hoyEn());
  mostrarEsqueletoDia();
  mostrarEsqueletoHistorial();
  pintarTablas(prepararDiaInicial(), prepararHistorial());
}