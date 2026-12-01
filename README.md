# OralDesk — Gestor de consultorio odontológico

**Proyecto Final · Bases de Datos NoSQL**
Instituto Tecnológico de Tepic

| Integrante | Usuario de GitHub |
|---|---|
| Ibarra Lara Edwar Rodrigo | @Edroibarrala |
| Luis Angel Landeros | @Landerosv | 
| Nombre Apellido | @usuario |

📹 **Video demo:** _[enlace al video]_

---

## 1. Descripción

OralDesk es una aplicación web para administrar una clínica dental. Una misma clínica puede tener varias **sucursales**, y su personal registra **pacientes** y agenda **citas** con los dentistas. Cada clínica es una **organización** independiente: sus usuarios solo ven sus propios datos.

## 2. Arquitectura

```mermaid
flowchart LR
    A[Interfaz web<br/>HTML + JavaScript] -- "fetch / JSON + JWT" --> B[Servidor Express<br/>rutas → middlewares → controladores]
    B -- Mongoose --> C[(MongoDB Atlas)]
```

- **Interfaz:** pantallas en `public/` que consumen la API con `fetch` y muestran mensajes de éxito y error.
- **Servidor:** Express organizado en `routes`, `controllers`, `models` y `middlewares`.
- **Middlewares:** verificación del token, permisos por rol y un manejador central de errores que devuelve el código HTTP adecuado.
- **Base de datos:** MongoDB Atlas; la cadena de conexión y el secreto del token se leen de variables de entorno (`.env`).

## 3. Diseño de la base de datos

```mermaid
erDiagram
    ORGANIZACION ||--o{ USUARIO : tiene
    ORGANIZACION ||--o{ SUCURSAL : tiene
    ORGANIZACION ||--o{ PACIENTE : atiende
    PACIENTE ||--o{ CITA : agenda
    USUARIO ||--o{ CITA : "atiende (dentista)"
    SUCURSAL ||--o{ CITA : "se realiza en"

    ORGANIZACION { string nombre  bool activo }
    USUARIO { string nombre  string correo  string rol  bool esDentista  bool activo }
    SUCURSAL { string nombre  string direccion  string horaApertura  string horaCierre  int consultorios }
    PACIENTE { string nombre  string apellidos  date fechaNacimiento  string telefono  object contactoEmergencia }
    CITA { date fecha  string horaInicio  string horaFin  string motivo  string estado }
```

**Decisiones de diseño**

- **Referencias** (`ObjectId` con `ref`) entre colecciones, porque pacientes, dentistas y sucursales se consultan por separado y cambian con el tiempo.
- **Subdocumento** para el contacto de emergencia del paciente, que siempre se lee junto con él.
- **Validaciones** en los esquemas: formatos de teléfono, correo y hora; rangos de fechas; campos obligatorios; `enum` para roles y estados de cita.
- **Índices únicos** para evitar pacientes y sucursales duplicados dentro de una clínica, con colación en español (ignora mayúsculas y acentos).
- **Borrado lógico:** los registros se desactivan o cancelan en lugar de eliminarse, para conservar el historial.
- La **edad** del paciente es un campo virtual: se calcula, no se guarda.

## 4. Funcionalidades

| Módulo | Operaciones | Consultas destacadas |
|---|---|---|
| Usuarios | CRUD (propietario) | Búsqueda por nombre o correo, filtro activo/inactivo |
| Sucursales | CRUD | Búsqueda por nombre, límite de sucursales activas |
| Pacientes | CRUD | Búsqueda por varias palabras, paginación, orden por apellidos |
| Citas | CRUD | Rango de fechas, filtros por dentista/sucursal/estado, `populate`, resumen con `aggregate` y `$lookup` |
| Cuenta | Perfil, cambio de contraseña, cerrar sesiones | — |

Reglas de negocio de las citas: deben quedar dentro del horario de la sucursal, no pueden empalmarse con otra cita del mismo dentista ni del mismo paciente, y no pueden superar el número de consultorios de la sucursal.

## 5. Cómo ejecutarlo

1. Clonar e instalar:
   ```bash
   git clone https://github.com/Landerosv/OralDesk.git
   cd OralDesk/OralDesk-web
   npm install
   ```
2. Crear `OralDesk-web/.env`:
   ```env
   PORT=3000
   MONGODB_URI=mongodb+srv://<usuario>:<contraseña>@<cluster>.mongodb.net/oraldesk
   JWT_SECRET=una_frase_larga_y_secreta
   ```
3. Iniciar con `npm run dev` y abrir http://localhost:3000.
4. Registrar una clínica desde la pantalla de registro, o con:
   ```bash
   node crearAdmin.js "Clínica Dental" "Nombre" correo@ejemplo.com contraseña123
   ```

## 6. Endpoints principales

| Recurso | GET | POST | PUT | DELETE |
|---|---|---|---|---|
| `/api/usuarios` | lista / uno | crear | editar | desactivar |
| `/api/sucursales` | lista / una | crear | editar | desactivar |
| `/api/pacientes` | lista / uno | crear | editar | desactivar |
| `/api/citas` | lista / una / resumen | agendar | reprogramar | cancelar |

Autenticación: `POST /api/auth/login`, `POST /api/auth/registro`, `PUT /api/auth/password`.

## 7. Pendientes

- [ ] Módulo de pagos
- [ ] Expedientes clínicos
- [ ] Inventario de material
