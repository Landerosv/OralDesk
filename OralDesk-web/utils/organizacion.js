// generalizacion de metodo para minimizar codigo en otro js

// Limita toda consulta a la organización de quien hace la petición.
// El organizacionId sale del token (ya verificado contra la base), nunca de lo que mande la pantalla.
function deMiOrganizacion(req, extra = {}) {
  return { ...extra, organizacionId: req.usuario.organizacionId };
}
module.exports = { deMiOrganizacion };