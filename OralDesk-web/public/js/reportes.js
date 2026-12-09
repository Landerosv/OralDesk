const sesion = validarAcceso();
const esPropietario = sesion && sesion.usuario.rol === 'propietario';
if (sesion && !esPropietario) window.location.replace('principal.html');

const form = $('formReporte');
const campos = form.elements;
const resultado = $('resultado');
const cargaReporte = $('cargaReporte');
const tabla = $('tablaReporte');
const btnGenerar = $('btnGenerar');
const btnCsv = $('btnCsv');

const ANCHOS = { texto: 16, dinero: 12, numero: 11 };

const NOTAS = {
  citas: 'Citas con fecha de inicio dentro del periodo, según su estado actual.',
  ingresos: 'Pagos cobrados en el periodo, por método de pago. Las correcciones son ajustes que devuelven un pago y se restan del método con el que se pagó.',
  tratamientos: 'Tratamientos registrados en las consultas del periodo. Piezas tratadas: suma de las piezas indicadas en cada tratamiento.',
  inventario: 'Entradas, salidas y ajustes del periodo. En un traspaso, se registra una salida en la sucursal de origen y una entrada en la de destino. La existencia y el valor son los de este momento.'
};

let ultimo = null;

function hoy() {
  const fecha = new Date();
  const mes = String(fecha.getMonth() + 1).padStart(2, '0');
  const dia = String(fecha.getDate()).padStart(2, '0');
  return fecha.getFullYear() + '-' + mes + '-' + dia;
}

const REGLAS = [
  {
    campo: campos.desde,
    valido: (campo) => campo.value !== '',
    texto: 'Elige la fecha de inicio'
  },
  {
    campo: campos.hasta,
    valido: (campo) => campo.value !== '' && campo.value >= campos.desde.value && campo.value <= hoy(),
    texto: (campo) => {
      if (!campo.value) return 'Elige la fecha final';
      if (campo.value < campos.desde.value) return 'La fecha final debe ser igual o posterior a la inicial';
      return 'La fecha final no puede ser posterior a hoy';
    }
  }
];

for (const regla of REGLAS) Globos.vincular(regla.campo, regla);
campos.desde.addEventListener('input', () => Globos.ocultar(campos.hasta));

function formato(valor, tipo) {
  if (valor == null) return '';
  if (tipo === 'dinero') return dinero.format(valor);
  if (tipo === 'numero') return Number(valor).toLocaleString('es-MX');
  return String(valor);
}

function pintarEncabezado(columnas) {
  const fila = document.createElement('tr');
  let anchoTotal = 0;

  for (const columna of columnas) {
    const th = document.createElement('th');
    const ancho = ANCHOS[columna.tipo] || ANCHOS.numero;
    anchoTotal += ancho;

    th.scope = 'col';
    th.style.setProperty('--ancho-columna', ancho + 'rem');
    if (columna.tipo !== 'texto') th.className = 'num';
    th.textContent = columna.titulo;
    fila.appendChild(th);
  }

  tabla.style.setProperty('--ancho-tabla', anchoTotal + 'rem');
  $('encabezado').replaceChildren(fila);
}

function pintar(d) {
  $('titulo').textContent = 'Reporte de ' + d.titulo.toLowerCase();

  const sucursal = d.consolidado
    ? 'todas las sucursales (consolidado)'
    : d.sucursales?.[0]?.nombre || 'sucursal seleccionada';
  const generado = new Date(d.generadoEn).toLocaleString('es-MX', {
    dateStyle: 'medium', timeStyle: 'short'
  });
  $('subtitulo').textContent = 'Del ' + d.desde + ' al ' + d.hasta + ' · ' + sucursal + ' · generado ' + generado;

  pintarEncabezado(d.columnas);

  const cuerpo = $('cuerpo');
  cuerpo.replaceChildren();
  for (const fila of d.filas) {
    const tr = cuerpo.insertRow();
    for (const columna of d.columnas) {
      crearCelda(tr, formato(fila[columna.clave], columna.tipo), columna.tipo === 'texto' ? '' : 'num');
    }
  }

  if (!d.filas.length) filaVacia(cuerpo, d.columnas.length, 'No hay datos en este periodo');

  const pie = $('pie');
  pie.replaceChildren();
  if (d.totales && d.filas.length) {
    const tr = pie.insertRow();
    for (const columna of d.columnas) {
      crearCelda(tr, formato(d.totales[columna.clave], columna.tipo), columna.tipo === 'texto' ? '' : 'num');
    }
  }

  const nota = NOTAS[d.tipo] || '';
  $('nota').textContent = nota;
  $('nota').hidden = !nota;
  $('accionesReporte').hidden = false;
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!esPropietario || btnGenerar.disabled || !Globos.validar(REGLAS)) return;

  const tipo = campos.tipo.value;
  const params = new URLSearchParams({ desde: campos.desde.value, hasta: campos.hasta.value });
  if (campos.sucursalId.value) params.set('sucursalId', campos.sucursalId.value);

  ultimo = null;
  btnGenerar.disabled = true;
  resultado.hidden = true;
  cargaReporte.hidden = false;

  try {
    const r = await api('/api/reportes/' + encodeURIComponent(tipo) + '?' + params);
    if (!r.ok) {
      Aviso.mostrar(r.datos?.msg || 'No se pudo generar el reporte');
      return;
    }

    pintar(r.datos);
    ultimo = { tipo, params };
    resultado.hidden = false;
  } catch {
    Aviso.mostrar(ERROR_RED);
  } finally {
    cargaReporte.hidden = true;
    btnGenerar.disabled = false;
  }
});

btnCsv.addEventListener('click', async () => {
  if (!ultimo || btnCsv.disabled) return;

  const { tipo, params } = ultimo;
  const consulta = new URLSearchParams(params);
  consulta.set('formato', 'csv');
  btnCsv.disabled = true;

  try {
    const r = await fetch('/api/reportes/' + encodeURIComponent(tipo) + '?' + consulta, {
      headers: { Authorization: 'Bearer ' + sesion.token }
    });

    if (!r.ok) {
      const datos = await r.json().catch(() => ({}));
      Aviso.mostrar(datos.msg || 'No se pudo descargar el CSV');
      return;
    }

    const url = URL.createObjectURL(await r.blob());
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = 'reporte-' + tipo + '-' + params.get('desde') + '_' + params.get('hasta') + '.csv';
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    Aviso.mostrar('No se pudo descargar el CSV');
  } finally {
    btnCsv.disabled = false;
  }
});

$('btnImprimir').addEventListener('click', () => {
  if (ultimo) window.print();
});

async function cargarSucursales() {
  try {
    const r = await api('/api/sucursales');
    if (!r.ok) {
      Aviso.mostrar(r.datos?.msg || 'No se pudieron cargar las sucursales');
      return;
    }

    const opciones = r.datos.map((s) => ({
      valor: s._id,
      texto: s.nombre + (s.activo === false ? ' (desactivada)' : '')
    }));
    llenarSelect(campos.sucursalId, opciones, 'Todas las sucursales');
  } catch {
    Aviso.mostrar(ERROR_RED);
  } finally {
    campos.sucursalId.disabled = false;
  }
}

if (esPropietario) {
  iniciarEncabezado(sesion);

  const dia = hoy();
  campos.hasta.value = dia;
  campos.hasta.max = dia;
  campos.desde.value = dia.slice(0, 8) + '01';

  btnGenerar.disabled = false;
  cargarSucursales();
}