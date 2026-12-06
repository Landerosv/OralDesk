////////////////

    require('dotenv').config();
    const path = require('path');
    const express = require('express');
    const morgan = require('morgan');
    const conectarDB = require('./config/db');
    const { rutaNoEncontrada, manejadorErrores } = require('./middlewares/errorHandler');

    if (!process.env.JWT_SECRET) {
        console.error('Falta JWT_SECRET en el archivo .env');
        process.exit(1);
    }

    const app = express();
    app.set('trust proxy', 1);
    app.use(morgan('dev'));
    app.use(express.json());

    // Rutas
    app.use(express.static(path.join(__dirname, 'public')));
    app.use('/api/auth', require('./routes/auth'));
    app.use('/api/sucursales', require('./routes/sucursales'));
    app.use('/api/usuarios', require('./routes/usuarios'));
    app.use('/api/cuenta', require('./routes/cuenta'));
    app.use('/api/pacientes', require('./routes/pacientes'));
    app.use('/api/citas', require('./routes/citas'));
    app.use('/api/productos', require('./routes/productos'));
    app.use('/api/inventario', require('./routes/inventario'));
    app.use('/api/expedientes', require('./routes/expedientes'));
    app.use('/api/consultas', require('./routes/consultas'));
    app.use('/api/cuentas', require('./routes/cuentas'));
    app.use('/api/cortes', require('./routes/cortes'));
    app.use('/api/reportes', require('./routes/reportes'));
    app.use('/api/horarios', require('./routes/horarios'));
    // Errores (siempre al final)
    app.use('/api', rutaNoEncontrada);
    app.use(manejadorErrores);

    const PORT = process.env.PORT || 3000;

   conectarDB()
        .then(() => {
            app.listen(PORT, () => console.log(`Servidor en http://localhost:${PORT}`));
        })
        .catch((error) => {
            console.error('No se pudo conectar a Atlas:', error.message);
        });