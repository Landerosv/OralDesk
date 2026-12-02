
    const ZONAS_MX = [
        { id: 'America/Mexico_City', nombre: 'Centro (CDMX, Jalisco, Nuevo León, Yucatán...)' },
        { id: 'America/Cancun', nombre: 'Sureste (Quintana Roo)' },
        { id: 'America/Mazatlan', nombre: 'Pacífico (Sinaloa, Nayarit, Baja California Sur, Sonora)' },
        { id: 'America/Tijuana', nombre: 'Noroeste (Baja California)' }
    ];

    const IDS_ZONAS = ZONAS_MX.map((z) => z.id);

    module.exports = { ZONAS_MX, IDS_ZONAS };