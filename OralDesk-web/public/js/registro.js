const form = document.getElementById('formRegistro');
form.noValidate = true;
const boton = document.getElementById('btnRegistrar');
const c = form.elements;

for (const ojito of form.querySelectorAll('.ver-contrasena')) {
  const campo = document.getElementById(ojito.getAttribute('aria-controls'));

  function mostrarContraseña(visible) {
    campo.type = visible ? 'text' : 'password';
    ojito.setAttribute('aria-pressed', String(visible));
  }

  ojito.addEventListener('click', () => mostrarContraseña(campo.type === 'password'));

  campo.addEventListener('input', () => {
    if (!campo.value && campo.type === 'text') mostrarContraseña(false);
  });

  form.addEventListener('reset', () => mostrarContraseña(false));
}

const correoValido = (campo) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(campo.value.trim());
const noVacio = (campo) => campo.value.trim().length > 0;
const passwordLargo = (campo) => campo.value.length >= 8;
const passwordsIguales = () => c.password.value === c.password2.value;

const reglas = [
  { campo: c.organizacion, valido: noVacio,          texto: 'Escribe el nombre de tu clínica' },
  { campo: c.nombre,       valido: noVacio,          texto: 'Escribe tu nombre' },
  { campo: c.correo,       valido: correoValido,     texto: 'Escribe tu correo correctamente' },
  { campo: c.password,     valido: passwordLargo,    texto: 'La contraseña debe tener al menos 8 caracteres' },
  { campo: c.password2,    valido: passwordsIguales, texto: 'Las contraseñas no coinciden' }
];

reglas.forEach((r) => Globos.vincular(r.campo, { valido: r.valido, texto: r.texto }));

c.password.addEventListener('input', () => {
  if (c.password2.value) Globos.ocultar(c.password2);
});

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  Aviso.ocultar();

  if (!Globos.validar(reglas)) return;

  boton.disabled = true;
  Aviso.cargando('Creando tu clínica...');
  try {
    const respuesta = await fetch('/api/auth/registro', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        organizacion: c.organizacion.value.trim(),
        nombre: c.nombre.value.trim(),
        correo: c.correo.value.trim(),
        password: c.password.value,
        esDentista: c.esDentista.checked,
        zonaHoraria: c.zonaHoraria.value
      })
    });
    const datos = await respuesta.json().catch(() => ({}));

    if (!respuesta.ok) {
      Aviso.mostrar(datos.msg || 'No se pudo registrar');
      return; // el formulario conserva lo escrito para que corrija
    }

    form.reset();
    Aviso.mostrar(datos.msg || 'Clínica registrada');
    setTimeout(() => { window.location.href = 'index.html'; }, 2000);
  } catch (error) {
    Aviso.mostrar('No se pudo conectar con el servidor ➜ Intenta de nuevo');
  } finally {
    boton.disabled = false;
  }
});