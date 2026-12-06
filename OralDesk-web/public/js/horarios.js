const sesion = validarAcceso();
const esPropietario = !!sesion && sesion.usuario.rol === 'propietario';
const $ = (id) => document.getElementById(id);
const DIAS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
let franjas = []; // las que se están editando: { dia, desde, hasta }
let asignados = [];
let sucursales = [];

function avisar(texto, bien) {
  $('mensaje').textContent = bien ? '' : texto;
  $('exito').textContent = bien ? texto : '';
}

function sucursalElegida() { return sucursales.find((s) => s._id === $('selSucursal').value); }

function pintarSemana() {
  const cuerpo = $('dias');
  cuerpo.replaceChildren();
  for (let dia = 1; dia <= 7; dia++) {
    const tr = cuerpo.insertRow();
    tr.insertCell().textContent = DIAS[dia];
    const celda = tr.insertCell();
    franjas.forEach((f, i) => {
      if (f.dia !== dia) return;
      const div = document.createElement('div');
      div.className = 'franja';
      const desde = document.createElement('input');
      desde.type = 'time'; desde.step = 900; desde.value = f.desde; desde.setAttribute('aria-label', DIAS[dia] + ' desde');
      desde.addEventListener('change', () => { f.desde = desde.value; });
      const hasta = document.createElement('input');
      hasta.type = 'time'; hasta.step = 900; hasta.value = f.hasta; hasta.setAttribute('aria-label', DIAS[dia] + ' hasta');
      hasta.addEventListener('change', () => { f.hasta = hasta.value; });
      const quitar = document.createElement('button');
      quitar.type = 'button'; quitar.textContent = 'Quitar';
      quitar.addEventListener('click', () => { franjas.splice(i, 1); pintarSemana(); });
      div.append(desde, ' a ', hasta, ' ', quitar);
      if (!esPropietario) { desde.disabled = true; hasta.disabled = true; quitar.hidden = true; }
      celda.appendChild(div);
    });
    if (!franjas.some((f) => f.dia === dia)) celda.append('No atiende');
    if (esPropietario) {
      const agregar = document.createElement('button');
      agregar.type = 'button'; agregar.textContent = '+ Agregar franja';
      agregar.addEventListener('click', () => {
        const s = sucursalElegida();
        franjas.push({ dia, desde: s ? s.horaApertura : '09:00', hasta: s ? s.horaCierre : '18:00' });
        pintarSemana();
      });
      celda.appendChild(document.createElement('br'));
      celda.appendChild(agregar);
    }
  }
}

function cargarEnEditor() {
  const h = asignados.find((x) => x.dentista && x.sucursal && x.dentista._id === $('selDentista').value && x.sucursal._id === $('selSucursal').value);
  franjas = h ? h.franjas.map((f) => ({ ...f })) : [];
  const s = sucursalElegida();
  $('ayuda').firstChild.textContent = (s ? `Horario de la sucursal: ${s.horaApertura} a ${s.horaCierre}. ` : '') +
    (h ? 'Este dentista ya tiene horario aquí; al guardar se reemplaza.' : 'Este dentista aún no tiene horario aquí: se agenda con el de la sucursal.');
  pintarSemana();
}

const resumen = (fr) => {
  const porDia = new Map();
  for (const f of fr) porDia.set(f.dia, [...(porDia.get(f.dia) || []), `${f.desde}–${f.hasta}`]);
  return [...porDia.entries()].sort((a, b) => a[0] - b[0]).map(([d, rs]) => `${DIAS[d]} ${rs.join(', ')}`).join(' · ');
};

function pintarLista() {
  const cuerpo = $('lista');
  cuerpo.replaceChildren();
  if (!asignados.length) { const td = cuerpo.insertRow().insertCell(); td.colSpan = 4; td.textContent = 'Todavía no hay horarios asignados'; return; }
  for (const h of asignados) {
    const tr = cuerpo.insertRow();
    tr.insertCell().textContent = h.dentista ? h.dentista.nombre + (h.dentista.activo ? '' : ' (desactivado)') : '(eliminado)';
    tr.insertCell().textContent = h.sucursal ? h.sucursal.nombre + (h.sucursal.activo ? '' : ' (desactivada)') : '(eliminada)';
    tr.insertCell().textContent = resumen(h.franjas);
    const acciones = tr.insertCell();
    const ver = document.createElement('button');
    ver.type = 'button'; ver.textContent = esPropietario ? 'Editar' : 'Ver';
    ver.addEventListener('click', () => {
      if (h.dentista) $('selDentista').value = h.dentista._id;
      if (h.sucursal) $('selSucursal').value = h.sucursal._id;
      cargarEnEditor();
      $('editor').scrollIntoView();
    });
    acciones.appendChild(ver);
    if (esPropietario) {
      const quitar = document.createElement('button');
      quitar.type = 'button'; quitar.textContent = 'Quitar';
      quitar.addEventListener('click', async () => {
        if (!confirm('¿Quitar este horario? El dentista se agendará con el horario de la sucursal.')) return;
        const r = await api('/api/horarios/' + encodeURIComponent(h._id), 'DELETE');
        if (!r.ok) return avisar((r.datos && r.datos.msg) || 'No se pudo quitar el horario');
        avisar('Horario quitado', true);
        await recargar();
      });
      acciones.append(' ', quitar);
    }
  }
}

async function recargar() {
  const r = await api('/api/horarios');
  asignados = r.ok && Array.isArray(r.datos) ? r.datos : [];
  pintarLista();
  cargarEnEditor();
}

$('btnGuardar').addEventListener('click', async () => {
  avisar('');
  const boton = $('btnGuardar');
  boton.disabled = true;
  try {
    const cuerpo = { dentistaId: $('selDentista').value, sucursalId: $('selSucursal').value, franjas };
    const r = await api('/api/horarios', 'PUT', cuerpo);
    if (!r.ok) return avisar((r.datos && r.datos.msg) || 'No se pudo guardar el horario');
    let texto = 'Horario guardado';
    const fuera = r.datos.citasFueraDeHorario;
    if (fuera > 0) texto += `. Atención: ${fuera} cita(s) futura(s) de este dentista en esta sucursal quedan fuera del nuevo horario; reprográmalas en Citas.`;
    avisar(texto, true);
    await recargar();
  } catch (e) {
    avisar('No se pudo conectar con el servidor');
  } finally {
    boton.disabled = false;
  }
});

$('selDentista').addEventListener('change', cargarEnEditor);
$('selSucursal').addEventListener('change', cargarEnEditor);

async function iniciar() {
  if (!esPropietario) { $('btnGuardar').hidden = true; $('editor').querySelector('h2').textContent = 'Consultar horario'; }
  const r = await api('/api/citas/catalogos');
  if (!r.ok) return avisar('No se pudieron cargar los dentistas y sucursales');
  sucursales = r.datos.sucursales || [];
  for (const d of r.datos.dentistas || []) $('selDentista').appendChild(new Option(d.nombre, d._id));
  for (const s of sucursales) $('selSucursal').appendChild(new Option(s.nombre, s._id));
  await recargar();
}

if (sesion) iniciar();
