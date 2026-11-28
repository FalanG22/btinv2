// sql-sync-agent/src/database.ts
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

// Configuración de la conexión a la base de datos MySQL
const dbConfig = {
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
    port: process.env.DB_PORT ? parseInt(process.env.DB_PORT, 10) : 3306,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    // DECIMAL llega como número (no texto): los SUM(quantity) de los reportes siguen siendo numéricos.
    decimalNumbers: true
};

// Crear un pool de conexiones para reutilizar conexiones y mejorar el rendimiento
let pool: mysql.Pool;

export function getPool() {
    if (!pool) {
        try {
            pool = mysql.createPool(dbConfig);
            console.log('[DB] Pool de conexiones MySQL creado exitosamente.');
        } catch (error) {
            console.error('[DB] Error al crear el pool de conexiones MySQL:', error);
            process.exit(1);
        }
    }
    return pool;
}

// Función para verificar la conexión a la base de datos
export async function checkDbConnection() {
    try {
        const connection = await getPool().getConnection();
        console.log('[DB] Conexión a MySQL establecida exitosamente.');
        connection.release();
        return true;
    } catch (error) {
        console.error('[DB] Error de conexión con la base de datos MySQL:', error);
        return false;
    }
}
