const sesion = validarAcceso();
const esPropietario = sesion?.usuario.rol === 'propietario';

const formPerfil = $('formPerfil');
const formClinica = $('formClinica');
const formPassword = $('formPassword');
const btnCerrarTodas = $('btnCerrarTodas');
const mensajeCuenta = $('mensajeCuenta');

let cuentaCargada = false;
let enviando = false;
let cerrando = false;

const perfil = formPerfil.elements;
const clinica = formClinica.elements;
const claves = formPassword.elements;

const ojos = [
  [claves.actual, 'Mostrar contraseña actual'],
  [claves.nueva, 'Mostrar contraseña nueva'],
  [claves.nueva2, 'Mostrar confirmación de contraseña']
];

for (const [campo, etiqueta] of ojos) {
  const control = document.createElement('div');
  control.className = 'cuenta-control-clave';

  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = 'cuenta-ver-clave';
  boton.setAttribute('aria-controls', campo.id);
  boton.setAttribute('aria-label', etiqueta);
  boton.setAttribute('aria-pressed', 'false');
  boton.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/>
    <circle cx="12" cy="12" r="2.5"/>
    <path class="cuenta-ojo-tachado" d="m4 4 16 16"/>
  </svg>`;

  campo.before(control);
  control.append(campo, boton);

  function mostrar(visible) {
    campo.type = visible ? 'text' : 'password';
    boton.setAttribute('aria-pressed', String(visible));
  }

  boton.addEventListener('click', () => mostrar(campo.type === 'password'));

  campo.addEventListener('input', () => {
    if (!campo.value && campo.type === 'text') mostrar(false);
  });

  formPassword.addEventListener('reset', () => mostrar(false));
}

const reglasPerfil = [
  {
    campo: perfil.nombre,
    valido: (c) => tieneLetra(c.value),
    texto: 'Escribe un nombre con al menos una letra.'
  }
];

const reglasClinica = [
  {
    campo: clinica.nombre,
    valido: (c) => Boolean(c.value.trim()),
    texto: 'Escribe el nombre de la clínica.'
  }
];

const reglasPassword = [
  {
    campo: claves.actual,
    valido: (c) => Boolean(c.value),
    texto: 'Escribe tu contraseña actual.'
  },
  {
    campo: claves.nueva,
    valido: (c) => c.value.length >= 8,
    texto: 'La contraseña nueva debe tener al menos 8 caracteres.'
  },
  {
    campo: claves.nueva2,
    valido: (c) => c.value !== '' && c.value === claves.nueva.value,
    texto: 'Las contraseñas nuevas no coinciden.'
  }
];

for (const regla of [...reglasPerfil, ...reglasClinica, ...reglasPassword]) {
  Globos.vincular(regla.campo, { valido: regla.valido, texto: regla.texto });
}
claves.nueva.addEventListener('input', () => Globos.ocultar(claves.nueva2));

function actualizarControles() {
  const bloqueado = !sesion || enviando || cerrando;
  formPerfil.querySelector('fieldset').disabled = bloqueado || !cuentaCargada;
  formClinica.querySelector('fieldset').disabled = bloqueado || !cuentaCargada || !esPropietario;
  formPassword.querySelector('fieldset').disabled = bloqueado;
  btnCerrarTodas.disabled = bloqueado;
}

async function cargarCuenta() {
  const datos = [
    [$('datoCorreo'), '11rem'],
    [$('datoRol'), '5rem'],
    [$('datoDentista'), '2.5rem'],
    [$('datoDesde'), '6rem'],
    [$('datoClinica'), '10rem']
  ];
  const secciones = [formPerfil.closest('section'), formClinica.closest('section')];

  mensajeCuenta.hidden = true;

  for (const seccion of secciones) {
    seccion.setAttribute('aria-busy', 'true');
  }

  for (const [elemento, ancho] of datos) {
    const barra = Esqueleto.barra(ancho, '.8rem', 'cuenta-skeleton');
    barra.setAttribute('aria-hidden', 'true');
    elemento.replaceChildren(barra);
  }

  try {
    const r = await api('/api/cuenta');
    if (!r.ok) {
      mensajeCuenta.textContent = r.datos?.msg || 'No se pudieron cargar los datos de tu cuenta.';
      mensajeCuenta.hidden = false;
      return;
    }

    const { usuario, organizacion } = r.datos;

    $('datoCorreo').textContent = usuario.correo || '—';
    $('datoRol').textContent = usuario.rol || '—';
    $('datoDentista').textContent = usuario.esDentista ? 'Sí' : 'No';
    $('datoDesde').textContent = usuario.createdAt
      ? new Date(usuario.createdAt).toLocaleDateString('es-MX')
      : '—';
    $('datoClinica').textContent = organizacion?.nombre || '—';

    perfil.nombre.value = usuario.nombre || '';
    perfil.esDentista.checked = Boolean(usuario.esDentista);
    clinica.nombre.value = organizacion?.nombre || '';

    cuentaCargada = true;
  } catch {
    mensajeCuenta.textContent = ERROR_RED;
    mensajeCuenta.hidden = false;
  } finally {
    for (const seccion of secciones) {
      seccion.removeAttribute('aria-busy');
    }

    if (!cuentaCargada) {
      for (const [elemento] of datos) elemento.textContent = '—';
    }

    actualizarControles();
  }
}

async function enviar(ruta, metodo, cuerpo, alGuardar) {
  if (!sesion || enviando || cerrando) return;

  enviando = true;
  actualizarControles();
  Aviso.cargando('Guardando…');

  try {
    const r = await api(ruta, metodo, cuerpo);
    if (!r.ok) {
      Aviso.mostrar(r.datos?.msg || 'No se pudo completar el cambio.');
      return;
    }

    alGuardar(r.datos);
  } catch {
    Aviso.mostrar(ERROR_RED);
  } finally {
    enviando = false;
    actualizarControles();
  }
}

function salirDespuesDe(mensaje, demora) {
  cerrando = true;
  Aviso.mostrar(mensaje);
  setTimeout(cerrarSesion, demora);
}

formPerfil.addEventListener('submit', (evento) => {
  evento.preventDefault();
  if (!cuentaCargada || enviando || cerrando || !Globos.validar(reglasPerfil)) return;

  const datos = { nombre: perfil.nombre.value.trim() };
  if (esPropietario) datos.esDentista = perfil.esDentista.checked;

  enviar('/api/cuenta', 'PUT', datos, (usuario) => {
    actualizarUsuarioGuardado({ nombre: usuario.nombre, esDentista: usuario.esDentista });
    perfil.nombre.value = usuario.nombre;
    perfil.esDentista.checked = Boolean(usuario.esDentista);
    $('datoDentista').textContent = usuario.esDentista ? 'Sí' : 'No';
    Aviso.mostrar('Perfil actualizado.');
  });
});

formClinica.addEventListener('submit', (evento) => {
  evento.preventDefault();
  if (!esPropietario || !cuentaCargada || enviando || cerrando || !Globos.validar(reglasClinica)) return;

  enviar('/api/cuenta/organizacion', 'PUT', { nombre: clinica.nombre.value.trim() }, (organizacion) => {
    clinica.nombre.value = organizacion.nombre;
    $('datoClinica').textContent = organizacion.nombre;
    Aviso.mostrar('Nombre de la clínica actualizado.');
  });
});

formPassword.addEventListener('submit', (evento) => {
  evento.preventDefault();
  if (enviando || cerrando || !Globos.validar(reglasPassword)) return;

  enviar('/api/auth/password', 'PUT', {
    passwordActual: claves.actual.value,
    passwordNueva: claves.nueva.value
  }, (datos) => {
    formPassword.reset();
    salirDespuesDe(datos?.msg || 'Contraseña actualizada. Inicia sesión de nuevo.', 2000);
  });
});

btnCerrarTodas.addEventListener('click', async () => {
  if (enviando || cerrando) return;

  const aceptado = await confirmar('¿Quieres cerrar tu sesión en todos los dispositivos, incluido este?');
  if (!aceptado) return;

  enviar('/api/cuenta/cerrar-sesiones', 'POST', undefined, (datos) => {
    salirDespuesDe(datos?.msg || 'Se cerraron todas las sesiones.', 1500);
  });
});

if (sesion) {
  $('filaDentista').hidden = !esPropietario;
  $('datoClinica').hidden = esPropietario;
  formClinica.hidden = !esPropietario;
  actualizarControles();
  cargarCuenta();
}