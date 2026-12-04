const sesion = validarAcceso();
const params = new URLSearchParams(window.location.search);
const idPaciente = params.get('paciente') || '';
const idMovimiento = params.get('id') || '';
const REGEX_ID = /^[0-9a-fA-F]{24}$/;
const TIPOS = { cargo: 'Cargo', pago: 'Pago', ajuste: 'Ajuste' };
const METODOS = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };
const $ = (id) => document.getElementById(id);
const dinero = (n) => Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

function fila(titulo, valor) {
  const dt = document.createElement('dt');
  dt.textContent = titulo;
  const dd = document.createElement('dd');
  dd.textContent = valor;
  $('datos').append(dt, dd);
}

async function cargar() {
  if (!REGEX_ID.test(idPaciente) || !REGEX_ID.test(idMovimiento)) {
    $('mensaje').textContent = 'El enlace del comprobante no es válido';
    return;
  }
  $('volver').href = 'cobros.html?id=' + encodeURIComponent(idPaciente);
  const r = await api('/api/cuentas/' + idPaciente + '/movimientos/' + idMovimiento);
  if (!r.ok) {
    $('mensaje').textContent = (r.datos && r.datos.msg) || 'No se pudo cargar el comprobante';
    return;
  }
  const { movimiento: m, paciente, saldoActual } = r.datos;
  const zona = m.sucursalId && m.sucursalId.zonaHoraria;
  let fecha;
  try {
    fecha = new Date(m.fecha).toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short', timeZone: zona || undefined });
  } catch (e) {
    fecha = new Date(m.fecha).toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' });
  }
  $('folio').textContent = m.folio;
  fila('Tipo', TIPOS[m.tipo] || m.tipo);
  fila('Fecha', fecha);
  fila('Paciente', paciente.nombre + ' ' + paciente.apellidos);
  fila('Sucursal', (m.sucursalId && m.sucursalId.nombre) || '');
  fila(m.tipo === 'ajuste' ? 'Motivo' : 'Concepto', m.concepto);
  if (m.tipo === 'pago') fila('Método de pago', METODOS[m.metodo] || m.metodo);
  if (m.tipo === 'ajuste') fila('Efecto en el saldo', m.sentido === 'aumenta' ? 'Aumenta' : 'Disminuye');
  fila('Monto', dinero(m.monto));
  fila('Saldo después del movimiento', dinero(m.saldoDespues));
  fila('Saldo actual', dinero(saldoActual));
  if (m.referenciaId) fila('Corrige el movimiento', m.referenciaId.folio || '');
  if (m.registradoPor && m.registradoPor.nombre) fila('Registrado por', m.registradoPor.nombre);
  $('datos').hidden = false;
  $('btnImprimir').hidden = false;
}

$('btnImprimir').addEventListener('click', () => window.print());
if (sesion) cargar();
