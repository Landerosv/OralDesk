// Envío de correos con Resend (https://resend.com) por su API web: no requiere instalar nada.
// Variables de entorno: RESEND_API_KEY, CORREO_REMITENTE (opcional), APP_URL (dirección pública del sistema).

// Dirección pública del sistema, para armar los enlaces de los correos
function urlBase() {
  const url = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL : '');
  if (url) return url.replace(/\/+$/, '');
  if (process.env.NODE_ENV === 'production') throw new Error('Falta APP_URL en las variables de entorno');
  return 'http://localhost:' + (process.env.PORT || 3000);
}

async function enviarCorreo({ para, asunto, texto }) {
  const clave = process.env.RESEND_API_KEY;
  if (!clave) {
    if (process.env.NODE_ENV === 'production') throw new Error('Falta RESEND_API_KEY en las variables de entorno');
    // En desarrollo, sin servicio de correo, el mensaje se muestra en la consola
    console.log(`\n[correo de prueba] Para: ${para}\nAsunto: ${asunto}\n${texto}\n`);
    return;
  }
  const respuesta = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + clave, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.CORREO_REMITENTE || 'OralDesk <onboarding@resend.dev>', to: [para], subject: asunto, text: texto }),
    signal: AbortSignal.timeout(10000)
  });
  if (!respuesta.ok) {
    const detalle = await respuesta.text().catch(() => '');
    throw new Error('El servicio de correo respondió ' + respuesta.status + ': ' + detalle.slice(0, 200));
  }
}

module.exports = { enviarCorreo, urlBase };
