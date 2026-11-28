
// sql-sync-agent/src/index.ts
import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import compression from 'compression';
import { getPool, checkDbConnection } from './database';
import { v4 as uuidv4 } from 'uuid';
import { registerLocalAuthRoutes } from './local-auth';
import { registerPagedRoutes } from './paged';
import { registerMobileRoutes } from './mobile';
import { registerInventoryRoutes } from './inventory';
import http from 'http'; // Importar el módulo http
import crypto from 'crypto';
import { RowDataPacket } from 'mysql2';


dotenv.config();

const app = express();
const PORT = process.env.PORT || 3050;
const API_SECRET_TOKEN = process.env.API_SECRET_TOKEN;

if (!API_SECRET_TOKEN) {
    console.error("[ERROR] La variable de entorno API_SECRET_TOKEN es obligatoria.");
    process.exit(1);
}

// --- Middlewares ---
app.use(cors());
app.use(compression()); // gzip: las respuestas grandes (maestro, series) pesan 5-10 veces menos
app.use(express.json({ limit: '50mb' })); // Aumentar límite para subidas de CSV

// Middleware de autenticación de API Key
const authenticateToken = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ message: "Acceso no autorizado. Token ausente." });
    }
    if (token !== API_SECRET_TOKEN) {
        return res.status(403).json({ message: "Token no válido." });
    }
    next();
};

// Aplicar autenticación a todas las rutas de la API
app.use('/api', authenticateToken);


// --- Rutas de la API ---

// Ruta raíz y de estado
app.get('/', (req, res) => {
    res.status(200).send("Agente de Sincronización SQL para ZoneScan está activo.");
});
app.get('/api/health', async (req, res) => {
    const isDbConnected = await checkDbConnection();
    if (isDbConnected) {
        res.status(200).json({ status: 'ok', database: 'connected' });
    } else {
        res.status(500).json({ status: 'error', database: 'disconnected' });
    }
});


// --- Rutas de Usuarios ---
// Rutas de autenticación y gestión de usuarios locales (ver local-auth.ts)
registerLocalAuthRoutes(app);
registerPagedRoutes(app);
registerMobileRoutes(app);
registerInventoryRoutes(app);

app.get('/api/users', async (req, res) => {
    const { company } = req.query;
    if (!company) {
        return res.status(400).json({ message: 'El parámetro company es requerido.' });
    }
    try {
        const pool = getPool();
        const [rows] = await pool.query('SELECT * FROM users WHERE company = ?', [company]);
        res.json(rows);
    } catch (e: any) {
        res.status(500).json({ message: `Error al obtener usuarios: ${e.message}` });
    }
});


// --- Rutas de Productos (Maestros) ---
app.get('/api/products/count', async (req, res) => {
    try {
        const [[row]]: any = await getPool().query('SELECT COUNT(*) AS total FROM products');
        res.json({ total: Number(row.total) });
    } catch (e: any) {
        res.status(500).json({ message: `Error al contar productos: ${e.message}` });
    }
});

// Huella del maestro por bloque (solo lectura). Recorre los productos en el mismo orden y con los
// mismos cortes que la descarga por lotes (ORDER BY code, de a `chunkSize`) y devuelve, por bloque,
// su rango, cantidad y un SHA-1 de sus filas. Sirve para que el cliente sepa qué bloques cambiaron
// y baje solo esos. Todavía no lo usa la app.
app.get('/api/products/fingerprint', async (req, res) => {
    const requested = Math.trunc(Number(req.query.chunkSize ?? 20000));
    const chunkSize = Number.isFinite(requested) && requested > 0 ? Math.min(requested, 50000) : 20000;
    try {
        const pool = getPool();
        const chunks: { index: number; minCode: string; maxCode: string; count: number; sha1: string }[] = [];
        let lastCode: string | null = null;
        for (let index = 0; ; index++) {
            const [rows]: any = await pool.query(
                lastCode === null
                    ? 'SELECT code, sku, description, type FROM products ORDER BY code ASC LIMIT ?'
                    : 'SELECT code, sku, description, type FROM products WHERE code > ? ORDER BY code ASC LIMIT ?',
                lastCode === null ? [chunkSize] : [lastCode, chunkSize],
            );
            if (rows.length === 0) break;
            const h = crypto.createHash('sha1');
            for (const r of rows) h.update(`${r.code}\t${r.sku ?? ''}\t${r.description ?? ''}\t${r.type ?? ''}\n`);
            chunks.push({ index, minCode: rows[0].code, maxCode: rows[rows.length - 1].code, count: rows.length, sha1: h.digest('hex') });
            lastCode = rows[rows.length - 1].code;
            if (rows.length < chunkSize) break;
        }
        const total = chunks.reduce((n, c) => n + c.count, 0);
        const all = crypto.createHash('sha1');
        for (const c of chunks) all.update(c.sha1);
        res.json({ chunkSize, total, sha1: all.digest('hex'), chunks });
    } catch (e: any) {
        res.status(500).json({ message: `Error al calcular la huella del maestro: ${e.message}` });
    }
});

app.get('/api/products', async (req, res) => {
    const { type, search, lastDocId, limit = 1000 } = req.query;
    try {
        const pool = getPool();
        let sql = 'SELECT * FROM products WHERE 1=1';
        const params: (string | number)[] = [];
        if (type) {
            sql += ' AND type = ?';
            params.push(String(type));
        }
        if (search) {
            sql += ' AND (code LIKE ? OR sku LIKE ? OR description LIKE ?)';
            const searchTerm = `%${search}%`;
            params.push(searchTerm, searchTerm, searchTerm);
        }
        if (lastDocId) {
            sql += ' AND code > ?';
            params.push(String(lastDocId));
        }
        // limit <= 0 (o inválido) significa "todos", con un tope para no traer las ~500k series de golpe.
        const MAX_PRODUCTS = 50000;
        const requested = Math.trunc(Number(limit));
        sql += ' ORDER BY code ASC LIMIT ?';
        params.push(Number.isFinite(requested) && requested > 0 ? Math.min(requested, MAX_PRODUCTS) : MAX_PRODUCTS);

        const [rows] = await pool.query(sql, params);
        res.json(rows);
    } catch (e: any) {
        res.status(500).json({ message: `Error al obtener productos: ${e.message}` });
    }
});

app.post('/api/products', async (req, res) => {
    const { code, sku, description, type } = req.body;
    try {
        const pool = getPool();
        const sql = 'INSERT INTO products (code, sku, description, type) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE sku=VALUES(sku), description=VALUES(description), type=VALUES(type)';
        await pool.query(sql, [code, sku, description, type]);
        res.status(201).json({ message: 'Producto creado/actualizado con éxito.' });
    } catch (e: any) {
        res.status(500).json({ message: `Error al crear producto: ${e.message}` });
    }
});

app.post('/api/products/batch', async (req, res) => {
    const { products, type } = req.body;
    if (!products || !Array.isArray(products) || products.length === 0) {
        return res.status(400).json({ message: 'No se proporcionaron productos válidos.' });
    }
    try {
        const pool = getPool();
        const values = products.map((p: any) => [p.code, p.sku, p.description, type]);
        const sql = 'INSERT INTO products (code, sku, description, type) VALUES ? ON DUPLICATE KEY UPDATE sku=VALUES(sku), description=VALUES(description), type=VALUES(type)';
        const [result] = await pool.query(sql, [values]);
        res.status(201).json({ message: `${(result as any).affectedRows} productos importados con éxito.`, count: (result as any).affectedRows });
    } catch (e: any) {
        res.status(500).json({ message: `Error en la importación masiva: ${e.message}` });
    }
});

app.delete('/api/products/type/:type', async (req, res) => {
    const { type } = req.params;
    if (type !== 'ean' && type !== 'serie') return res.status(400).json({ message: 'Tipo no válido.' });
    try {
        const pool = getPool();
        await pool.query('DELETE FROM products WHERE type = ?', [type]);
        // Los equipos con la APK ven una generación nueva y vuelven a bajar el maestro completo.
        try { await pool.query('UPDATE master_meta SET generation = generation + 1 WHERE id = 1'); } catch { /* migración móvil todavía no aplicada */ }
        res.json({ message: `Todos los productos de tipo ${type} han sido eliminados.` });
    } catch (e: any) {
        res.status(500).json({ message: `Error al eliminar productos: ${e.message}` });
    }
});


// --- Rutas de Zonas ---
app.get('/api/zones', async (req, res) => {
    const { company } = req.query;
    try {
        const pool = getPool();
        const [rows] = await pool.query('SELECT * FROM zones WHERE company = ? ORDER BY name ASC', [company]);
        res.json(rows);
    } catch (e: any) {
        res.status(500).json({ message: `Error al obtener zonas: ${e.message}` });
    }
});

app.post('/api/zones/batch', async (req, res) => {
    const { streetPrefix, streetFrom, streetTo, rackPrefix, rackFrom, rackTo, company } = req.body;
    
    const zonesToCreate = [];
    for (let s = streetFrom; s <= streetTo; s++) {
        for (let r = rackFrom; r <= rackTo; r++) {
            const street = s.toString().padStart(2, '0');
            const rack = r.toString().padStart(2, '0');
            zonesToCreate.push({
                id: uuidv4(),
                name: `${streetPrefix}${street}-${rackPrefix}${rack}`,
                description: `Generada: Calle ${street}, Estantería ${rack}`,
                company,
            });
        }
    }
    
    if (zonesToCreate.length === 0) {
        return res.status(400).json({ message: "No se generaron zonas para crear." });
    }

    try {
        const pool = getPool();
        const values = zonesToCreate.map(z => [z.id, z.name, z.description, z.company]);
        const sql = 'INSERT IGNORE INTO zones (id, name, description, company) VALUES ?';
        await pool.query(sql, [values]);
        res.status(201).json({ message: `${zonesToCreate.length} zonas creadas o verificadas con éxito.` });
    } catch (e: any) {
        console.error("Error en /api/zones/batch:", e);
        res.status(500).json({ message: `Error al crear zonas en lote: ${e.message}` });
    }
});

app.put('/api/zones/:id', async (req, res) => {
    const { id } = req.params;
    const { name, description } = req.body;
    if (!name && !description) {
        return res.status(400).json({ message: 'Se requiere al menos un campo para actualizar (nombre o descripción).' });
    }

    try {
        const pool = getPool();
        await pool.query('UPDATE zones SET name = ?, description = ? WHERE id = ?', [name, description, id]);
        res.json({ message: 'Zona actualizada con éxito.' });
    } catch (e: any) {
        res.status(500).json({ message: `Error al actualizar la zona: ${e.message}` });
    }
});

app.delete('/api/zones/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const pool = getPool();
        const [result] = await pool.query('DELETE FROM zones WHERE id = ?', [id]);
        if ((result as any).affectedRows === 0) {
            return res.status(404).json({ message: 'Zona no encontrada.' });
        }
        res.json({ message: 'Zona eliminada con éxito.' });
    } catch (e: any) {
        res.status(500).json({ message: `Error al eliminar la zona: ${e.message}` });
    }
});


app.post('/api/zones/batch-delete', async (req, res) => {
    const { all, from, to, company } = req.body;
    const pool = getPool();

    try {
        if (all) {
            const [result] = await pool.query('DELETE FROM zones WHERE company = ?', [company]);
            return res.json({ message: `${(result as any).affectedRows} zonas eliminadas.` });
        }

        if (from && to) {
            
            const [rows] = await pool.query<any[]>('SELECT id, name FROM zones WHERE company = ? ORDER BY name ASC', [company]);
            const fromIndex = rows.findIndex(z => z.id === from);
            const toIndex = rows.findIndex(z => z.id === to);

            if (fromIndex === -1 || toIndex === -1 || toIndex < fromIndex) {
                return res.status(400).json({ message: 'Rango de zonas no válido.' });
            }

            const idsToDelete = rows.slice(fromIndex, toIndex + 1).map(z => z.id);
            if (idsToDelete.length > 0) {
                const [result] = await pool.query('DELETE FROM zones WHERE id IN (?)', [idsToDelete]);
                return res.json({ message: `${(result as any).affectedRows} zonas eliminadas.` });
            }
            return res.json({ message: 'No se encontraron zonas para eliminar en el rango seleccionado.' });
        }

        return res.status(400).json({ message: 'Opciones de eliminación no válidas.' });
    } catch (e: any) {
        res.status(500).json({ message: `Error al eliminar zonas: ${e.message}` });
    }
});


// --- Rutas de Escaneos ---
app.get('/api/sessions/ean', async (req, res) => {
    const { userId } = req.query;
    try {
        const pool = getPool();
        const sql = `
            SELECT 
                se.sessionId, 
                zones.name as zoneName,
                zones.id as zoneId,
                se.countNumber, 
                users.name as userName,
                users.company as userCompany,
                se.syncDate,
                se.ean,
                se.quantity,
                products.sku,
                products.description
            FROM scans_ean se
            LEFT JOIN zones ON se.zoneId = zones.id
            LEFT JOIN users ON se.userId = users.id
            LEFT JOIN products ON se.ean = products.code
            WHERE se.userId = ?
            ORDER BY se.syncDate DESC
        `;
        const [rows] = await pool.query(sql, [userId]);
        res.json(rows);
    } catch (e: any) {
        res.status(500).json({ message: `Error al obtener sesiones EAN: ${e.message}` });
    }
});

app.get('/api/scans/series', async (req, res) => {
    const { userId } = req.query;
    try {
        const pool = getPool();
         const sql = `
            SELECT 
                ss.id,
                ss.serial,
                products.sku,
                products.description,
                ss.countNumber,
                zones.name as zoneName,
                zones.id as zoneId,
                users.name as userName,
                users.company as userCompany,
                ss.scannedAt
            FROM scans_series ss
            LEFT JOIN zones ON ss.zoneId = zones.id
            LEFT JOIN users ON ss.userId = users.id
            LEFT JOIN products ON ss.serial = products.code
            WHERE ss.userId = ?
            ORDER BY ss.scannedAt DESC
        `;
        const [rows] = await pool.query(sql, [userId]);
        res.json(rows);
    } catch (e: any) {
        res.status(500).json({ message: `Error al obtener escaneos de Series: ${e.message}` });
    }
});

app.get('/api/sessions/company/ean', async (req, res) => {
    const { company } = req.query;
    if (!company) return res.status(400).json({ message: 'Company is required' });
    try {
        const pool = getPool();
        const sql = `
            SELECT 
                se.sessionId, 
                zones.name as zoneName,
                zones.id as zoneId,
                se.countNumber, 
                users.name as userName,
                se.syncDate,
                se.ean,
                se.quantity,
                products.sku,
                products.description
            FROM scans_ean se
            LEFT JOIN zones ON se.zoneId = zones.id
            LEFT JOIN users ON se.userId = users.id
            LEFT JOIN products ON se.ean = products.code
            WHERE users.company = ?
            ORDER BY se.syncDate DESC
        `;
        const [rows] = await pool.query(sql, [company]);
        res.json(rows);
    } catch (e: any) {
        res.status(500).json({ message: `Error fetching company EAN sessions: ${e.message}` });
    }
});

app.get('/api/sessions/company/series', async (req, res) => {
    const { company } = req.query;
    if (!company) return res.status(400).json({ message: 'Company is required' });
    try {
        const pool = getPool();
        const sql = `
            SELECT 
                ss.id, ss.serial, ss.countNumber, ss.scannedAt,
                zones.name as zoneName, zones.id as zoneId,
                users.id as userId, users.name as userName,
                products.sku, products.description
            FROM scans_series ss
            LEFT JOIN zones ON ss.zoneId = zones.id
            LEFT JOIN users ON ss.userId = users.id
            LEFT JOIN products ON ss.serial = products.code
            WHERE users.company = ?
            ORDER BY ss.scannedAt DESC
        `;
        const [rows] = await pool.query(sql, [company]);
        res.json(rows);
    } catch (e: any) {
        res.status(500).json({ message: `Error fetching company series scans: ${e.message}` });
    }
});

app.delete('/api/sessions/company', async (req, res) => {
    const { sessionId, sessionType } = req.body;
    if (!sessionId || !sessionType) {
        return res.status(400).json({ message: 'sessionId and sessionType are required.' });
    }
    
    try {
        const pool = getPool();
        if (sessionType === 'ean') {
            await pool.query('DELETE FROM scans_ean WHERE sessionId = ?', [sessionId]);
        } else if (sessionType === 'serie') {
            const parts = sessionId.split('-');
            const finalCountNumber = parts.pop();
            const firstPart = parts.shift(); // 'serie'
            const userId = parts.shift(); 
            const zoneId = parts.join('-');
            
            await pool.query('DELETE FROM scans_series WHERE userId = ? AND zoneId = ? AND countNumber = ?', [userId, zoneId, finalCountNumber]);
        } else {
            return res.status(400).json({ message: 'Invalid sessionType.' });
        }
        res.status(200).json({ message: 'Session deleted successfully.' });
    } catch (e: any) {
        res.status(500).json({ message: `Error deleting session: ${e.message}` });
    }
});


app.post('/api/scans/ean-batch', async (req, res) => {
    const { userId, scans, zoneId, countNumber } = req.body;
    const sessionId = uuidv4();
    try {
        const pool = getPool();
        const values = scans.map((s: any) => [s.ean, s.quantity, zoneId, userId, countNumber, sessionId]);
        const sql = 'INSERT INTO scans_ean (ean, quantity, zoneId, userId, countNumber, sessionId) VALUES ?';
        await pool.query(sql, [values]);
        res.status(201).json({ message: 'Sesión de escaneo EAN guardada.' });
    } catch(e: any) {
        res.status(500).json({ message: `Error al guardar escaneos EAN: ${e.message}` });
    }
});

app.post('/api/scans/series-batch', async (req, res) => {
    const { userId, serials, zoneId, countNumber } = req.body;
    if (!userId || !zoneId || !Array.isArray(serials)) return res.status(400).json({ message: 'userId, zoneId y serials son requeridos.' });
    const pool = getPool();

    try {
        const [userRows] = await pool.query<RowDataPacket[]>('SELECT company FROM users WHERE id = ?', [userId]);
        if (userRows.length === 0) {
            return res.status(404).json({ message: 'Usuario no encontrado.' });
        }
        const currentUserCompany = userRows[0].company;
        const unique = [...new Set(serials.map((s: any) => String(s ?? '').trim()).filter(Boolean))] as string[];
        if (unique.length === 0) return res.status(201).json({ message: 'No había series para guardar.' });

        // 2 consultas por lote (antes eran 2 por serie).
        const [owners] = await pool.query<RowDataPacket[]>(
            'SELECT DISTINCT ss.serial, u.company FROM scans_series ss JOIN users u ON ss.userId = u.id WHERE ss.serial IN (?)', [unique]);
        const foreign = owners.find(o => o.company !== currentUserCompany);
        if (foreign) {
            return res.status(409).json({ message: `La serie "${foreign.serial}" ya fue escaneada por otra empresa (${foreign.company}).` });
        }
        const [dups] = await pool.query<RowDataPacket[]>('SELECT serial FROM scans_series WHERE countNumber = ? AND serial IN (?)', [countNumber, unique]);
        const inCount = new Set(dups.map(d => d.serial));
        const valuesToInsert = unique.filter(s => !inCount.has(s)).map(s => [s, zoneId, userId, countNumber]);

        if (valuesToInsert.length > 0) {
            await pool.query('INSERT IGNORE INTO scans_series (serial, zoneId, userId, countNumber) VALUES ?', [valuesToInsert]);
        }

        res.status(201).json({ message: 'Lote de series guardado con éxito. Se omitieron duplicados en el mismo conteo.' });

    } catch (e: any) {
        console.error("Error en /api/scans/series-batch:", e);
        res.status(500).json({ message: `Error al guardar series: ${e.message}` });
    }
});


// --- REPORTES ---
app.get('/api/reports/flat-ean-scans', async (req, res) => {
    const { company } = req.query;
    if (!company) {
        return res.status(400).json({ message: "El parámetro company es requerido." });
    }
    try {
        const pool = getPool();
        const sql = `
            SELECT 
                se.id, 
                se.ean, 
                p.sku, 
                p.description, 
                se.quantity, 
                z.name AS zoneName, 
                se.countNumber, 
                u.name AS userName,
                u.company as userCompany,
                se.syncDate
            FROM scans_ean se
            JOIN users u ON se.userId = u.id
            LEFT JOIN zones z ON se.zoneId = z.id
            LEFT JOIN products p ON se.ean = p.code
            WHERE u.company = ?
            ORDER BY se.syncDate DESC
        `;
        const [rows] = await pool.query(sql, [company]);
        res.json(rows);
    } catch (e: any) {
        res.status(500).json({ message: `Error al obtener historial EAN: ${e.message}` });
    }
});

app.get('/api/reports/flat-serial-scans', async (req, res) => {
    const { company } = req.query;
     if (!company) {
        return res.status(400).json({ message: "El parámetro company es requerido." });
    }
    try {
        const pool = getPool();
        const sql = `
            SELECT 
                ss.id,
                ss.serial,
                p.sku,
                p.description,
                ss.countNumber,
                z.name as zoneName,
                u.name as userName,
                u.company as userCompany,
                ss.scannedAt
            FROM scans_series ss
            JOIN users u ON ss.userId = u.id
            LEFT JOIN zones z ON ss.zoneId = z.id
            LEFT JOIN products p ON ss.serial = p.code
            WHERE u.company = ?
            ORDER BY ss.scannedAt DESC
        `;
        const [rows] = await pool.query(sql, [company]);
        res.json(rows);
    } catch (e: any) {
        res.status(500).json({ message: `Error al obtener historial de Series: ${e.message}` });
    }
});

app.get('/api/dashboard-stats/:userId', async (req, res) => {
    const { userId } = req.params;
    try {
        const pool = getPool();
        const [userRows]: any[] = await pool.query('SELECT company FROM users WHERE id = ?', [userId]);
        if (userRows.length === 0) {
            return res.status(404).json({ message: 'Usuario no encontrado.' });
        }
        const company = userRows[0].company;

        const [[eanResult]]: any = await pool.query('SELECT COALESCE(SUM(se.quantity), 0) as total FROM scans_ean se JOIN users u ON se.userId = u.id WHERE u.company = ?', [company]);
        const [[seriesResult]]: any = await pool.query('SELECT COUNT(ss.id) as total FROM scans_series ss JOIN users u ON ss.userId = u.id WHERE u.company = ?', [company]);
        const [[zonesResult]]: any = await pool.query('SELECT COUNT(id) as total FROM zones WHERE company = ?', [company]);
        const [[itemsResult]]: any = await pool.query('SELECT COUNT(code) as total FROM products');

        res.json({
            eanScansTotal: eanResult.total || 0,
            seriesScansTotal: seriesResult.total || 0,
            activeZones: zonesResult.total || 0,
            totalItems: itemsResult.total || 0,
        });

    } catch (e: any) {
        res.status(500).json({ message: `Error al obtener estadísticas del dashboard: ${e.message}` });
    }
});

app.get('/api/reports/ean-chart-data', async (req, res) => {
    const { company } = req.query;
    if (!company) {
        return res.status(400).json({ message: "El parámetro company es requerido." });
    }
    try {
        const pool = getPool();
        const sql = `
            SELECT 
                z.name,
                se.countNumber,
                SUM(se.quantity) as total
            FROM scans_ean se
            JOIN zones z ON se.zoneId = z.id
            WHERE z.company = ?
            GROUP BY z.name, se.countNumber
            ORDER BY z.name;
        `;
        const [rows]: any[] = await pool.query(sql, [company]);
        
        const chartData = rows.reduce((acc: any[], row: any) => {
            let zone = acc.find((z: any) => z.name === row.name);
            if (!zone) {
                zone = { name: row.name, count1: 0, count2: 0, count3: 0 };
                acc.push(zone);
            }
            zone[`count${row.countNumber}`] = row.total;
            return acc;
        }, []);

        res.json(chartData);
    } catch (e: any) {
        res.status(500).json({ message: `Error al obtener datos del gráfico EAN: ${e.message}` });
    }
});

app.get('/api/reports/series-chart-data', async (req, res) => {
    const { company } = req.query;
    if (!company) {
        return res.status(400).json({ message: "El parámetro company es requerido." });
    }
     try {
        const pool = getPool();
        const sql = `
            SELECT 
                z.name,
                ss.countNumber,
                COUNT(ss.id) as total
            FROM scans_series ss
            LEFT JOIN zones z ON ss.zoneId = z.id
            WHERE z.company = ?
            GROUP BY z.name, ss.countNumber
            ORDER BY z.name;
        `;
        const [rows]: any[] = await pool.query(sql, [company]);
        
        const chartData = rows.reduce((acc: any[], row: any) => {
            let zone = acc.find((z: any) => z.name === row.name);
            if (!zone) {
                zone = { name: row.name, count1: 0, count2: 0, count3: 0 };
                acc.push(zone);
            }
            zone[`count${row.countNumber}`] = row.total;
            return acc;
        }, []);

        res.json(chartData);
    } catch (e: any) {
        res.status(500).json({ message: `Error al obtener datos del gráfico Series: ${e.message}` });
    }
});

app.get('/api/reports/counts-report/ean', async (req, res) => {
    const { company } = req.query;
    try {
        const pool = getPool();
        const sql = `
            SELECT 
                se.ean,
                p.sku,
                p.description,
                z.name AS zoneName,
                SUM(CASE WHEN se.countNumber = 1 THEN se.quantity ELSE 0 END) as qty_c1,
                SUM(CASE WHEN se.countNumber = 2 THEN se.quantity ELSE 0 END) as qty_c2,
                SUM(CASE WHEN se.countNumber = 3 THEN se.quantity ELSE 0 END) as qty_c3
            FROM scans_ean se
            LEFT JOIN zones z ON se.zoneId = z.id
            LEFT JOIN users u ON se.userId = u.id
            LEFT JOIN products p ON se.ean = p.code
            WHERE u.company = ?
            GROUP BY se.ean, p.sku, p.description, z.name
            ORDER BY z.name, se.ean
        `;
        const [rows] = await pool.query(sql, [company]);
        res.json(rows);
    } catch (e: any) {
        res.status(500).json({ message: `Error al obtener reporte de conteos EAN: ${e.message}` });
    }
});

app.get('/api/reports/counts-report/series', async (req, res) => {
    const { company } = req.query;
    try {
        const pool = getPool();
        const sql = `
            SELECT
                ss.serial,
                p.sku,
                GROUP_CONCAT(DISTINCT CASE WHEN ss.countNumber = 1 THEN JSON_OBJECT('user', u.name, 'zone', z.name, 'date', ss.scannedAt) END) AS C1,
                GROUP_CONCAT(DISTINCT CASE WHEN ss.countNumber = 2 THEN JSON_OBJECT('user', u.name, 'zone', z.name, 'date', ss.scannedAt) END) AS C2,
                GROUP_CONCAT(DISTINCT CASE WHEN ss.countNumber = 3 THEN JSON_OBJECT('user', u.name, 'zone', z.name, 'date', ss.scannedAt) END) AS C3
            FROM scans_series ss
            LEFT JOIN users u ON ss.userId = u.id
            LEFT JOIN zones z ON ss.zoneId = z.id
            LEFT JOIN products p ON ss.serial = p.code
            WHERE u.company = ?
            GROUP BY ss.serial, p.sku
            ORDER BY ss.serial
        `;
        const [rows]: any[] = await pool.query(sql, [company]);

        // Process rows to parse JSON strings from GROUP_CONCAT
        const data = rows.map((row: any) => ({
            key: row.serial,
            serial: row.serial,
            sku: row.sku,
            C1: row.C1 ? JSON.parse(`[${row.C1}]`) : [],
            C2: row.C2 ? JSON.parse(`[${row.C2}]`) : [],
            C3: row.C3 ? JSON.parse(`[${row.C3}]`) : [],
        }));
        
        res.json(data);
    } catch (e: any) {
        console.error("Error en /api/reports/counts-report/series:", e);
        res.status(500).json({ message: `Error al obtener reporte de conteos de Series: ${e.message}` });
    }
});

// --- Conteo final de series: uno por serie, no uno por zona ---
// Una serie vale 1 en la zona donde quedó confirmada: la del C3 si se hizo, o la de C1 cuando C1 y C2
// la encontraron en la misma zona. Si C1 y C2 la vieron en zonas distintas, queda pendiente de C3
// (la misma regla que el Informe Auditoría de Series). Antes se calculaba zona por zona y una serie con
// C1 = C2 en una zona y C3 en otra sumaba 2.
async function seriesFinalZones(company: string, zoneId?: string | null): Promise<Map<string, string>> {
    const sql = `
        SELECT ss.serial,
               MAX(CASE WHEN ss.countNumber = 3 THEN ss.zoneId END) AS z3,
               MAX(CASE WHEN ss.countNumber = 1 THEN ss.zoneId END) AS z1,
               MAX(CASE WHEN ss.countNumber = 2 THEN ss.zoneId END) AS z2
        FROM scans_series ss JOIN users u ON u.id = ss.userId
        WHERE u.company = ?${zoneId ? ' AND ss.serial IN (SELECT serial FROM scans_series WHERE zoneId = ?)' : ''}
        GROUP BY ss.serial`;
    const [rows]: any = await getPool().query(sql, zoneId ? [company, zoneId] : [company]);
    const out = new Map<string, string>();
    for (const r of rows) {
        const z = r.z3 ?? (r.z1 && r.z1 === r.z2 ? r.z1 : null);
        if (z) out.set(r.serial, z);
    }
    return out;
}

app.get('/api/reports/sku-summary/all', async (req, res) => {
    const { company } = req.query;
    if (!company) {
        return res.status(400).json({ message: "El parámetro company es requerido." });
    }
    try {
        const pool = getPool();
        // --- AUDITORIA GRANULAR: AGRUPAR POR CÓDIGO Y ZONA PRIMERO ---
        const sql = `
            SELECT 
                p.sku,
                p.description,
                p.code,
                p.type,
                s.zoneId,
                SUM(CASE WHEN s.countNumber = 1 THEN s.quantity ELSE 0 END) as count1,
                SUM(CASE WHEN s.countNumber = 2 THEN s.quantity ELSE 0 END) as count2,
                SUM(CASE WHEN s.countNumber = 3 THEN s.quantity ELSE 0 END) as count3,
                SUM(s.quantity) as total
            FROM (
                SELECT ean as code, quantity, userId, countNumber, zoneId FROM scans_ean
                UNION ALL
                SELECT serial as code, 1 as quantity, userId, countNumber, zoneId FROM scans_series
            ) s
            JOIN users u ON s.userId = u.id
            JOIN products p ON s.code = p.code
            WHERE u.company = ?
            GROUP BY p.sku, p.description, p.type, s.zoneId, p.code
        `;

        const [rows]: any[] = await pool.query(sql, [company]);
        const finalZones = await seriesFinalZones(String(company));
        
        const summary = rows.reduce((acc: any, row: any) => {
            const key = `${row.sku}-${row.type}`;
            if (!acc[key]) {
                acc[key] = {
                    sku: row.sku,
                    description: row.description,
                    ean: row.code,
                    isSerial: row.type === 'serie',
                    count1: 0,
                    count2: 0,
                    count3: 0,
                    finalCount: 0,
                    total: 0
                };
            }
            const c1 = Number(row.count1 || 0);
            const c2 = Number(row.count2 || 0);
            const c3 = Number(row.count3 || 0);
            
            // --- LOGICA DE AUDITORIA ITEM POR ITEM ---
            let itemFinal = 0;
            if (row.type === 'serie') {
                itemFinal = finalZones.get(row.code) === row.zoneId ? 1 : 0;
            } else {
                if (c3 > 0) itemFinal = c3;
                else if (c1 > 0 && c1 === c2) itemFinal = c1;
            }

            acc[key].count1 += c1;
            acc[key].count2 += c2;
            acc[key].count3 += c3;
            acc[key].finalCount += itemFinal;
            acc[key].total += Number(row.total || 0);
            return acc;
        }, {} as Record<string, any>);
        
        res.json(Object.values(summary));
    } catch (e: any) {
        console.error("Error en /api/reports/sku-summary/all:", e);
        res.status(500).json({ message: `Error al obtener resumen por SKU: ${e.message}` });
    }
});


app.get('/api/reports/sku-summary/by-zone', async (req, res) => {
    const { company, zoneId } = req.query;
    if (!company) {
        return res.status(400).json({ message: "El parámetro company es requerido." });
    }
    try {
        const pool = getPool();
        let sql = `
            SELECT 
                p.sku,
                p.description,
                p.code,
                p.type,
                s.zoneId,
                SUM(CASE WHEN s.countNumber = 1 THEN s.quantity ELSE 0 END) as count1,
                SUM(CASE WHEN s.countNumber = 2 THEN s.quantity ELSE 0 END) as count2,
                SUM(CASE WHEN s.countNumber = 3 THEN s.quantity ELSE 0 END) as count3,
                SUM(s.quantity) as total
            FROM (
                SELECT ean as code, quantity, userId, countNumber, zoneId FROM scans_ean
                UNION ALL
                SELECT serial as code, 1 as quantity, userId, countNumber, zoneId FROM scans_series
            ) s
            JOIN users u ON s.userId = u.id
            JOIN products p ON s.code = p.code
            WHERE u.company = ?
        `;
        const params: string[] = [String(company)];

        if (zoneId && zoneId !== 'all') {
            sql += ' AND s.zoneId = ?';
            params.push(String(zoneId));
        }

        sql += `
            GROUP BY p.sku, p.description, p.type, s.zoneId, p.code
            ORDER BY p.sku
        `;
        
        const [rows]: any[] = await pool.query(sql, params);
        const finalZones = await seriesFinalZones(String(company), zoneId && zoneId !== 'all' ? String(zoneId) : null);
        
        const summary = rows.reduce((acc: any, row: any) => {
            const key = `${row.sku}-${row.type}`;
            if (!acc[key]) {
                acc[key] = {
                    sku: row.sku,
                    description: row.description,
                    ean: row.code,
                    isSerial: row.type === 'serie',
                    count1: 0,
                    count2: 0,
                    count3: 0,
                    count3Raw: 0, // lo escaneado realmente en el conteo 3
                    finalCount: 0,
                    total: 0
                };
            }
            const c1 = Number(row.count1 || 0);
            const c2 = Number(row.count2 || 0);
            const c3 = Number(row.count3 || 0);
            
            // --- LOGICA DE AUDITORIA ITEM POR ITEM ---
            let itemFinal = 0;
            if (row.type === 'serie') {
                itemFinal = finalZones.get(row.code) === row.zoneId ? 1 : 0;
            } else {
                if (c3 > 0) itemFinal = c3;
                else if (c1 > 0 && c1 === c2) itemFinal = c1;
            }

            acc[key].count1 += c1;
            acc[key].count2 += c2;
            // C3 muestra, por zona, el valor que define el conteo final: el C3 si se hizo,
            // o C1 cuando C1 = C2 y no hizo falta un tercer conteo. Las zonas sin final
            // (C1 != C2 sin C3) no suman, igual que en "Final".
            acc[key].count3 += itemFinal;
            acc[key].count3Raw += c3;
            acc[key].finalCount += itemFinal;
            acc[key].total += Number(row.total || 0);
            return acc;
        }, {} as Record<string, any>);

        res.json(Object.values(summary));

    } catch (e: any) {
        console.error("Error en /api/reports/sku-summary/by-zone:", e);
        res.status(500).json({ message: `Error al obtener resumen por SKU y zona: ${e.message}` });
    }
});

app.get('/api/reports/zone-summary/ean', async (req, res) => {
    const { company } = req.query;
    try {
        const pool = getPool();
        const sql = `
            SELECT 
                z.name AS zoneName,
                SUM(CASE WHEN se.countNumber = 1 THEN se.quantity ELSE 0 END) as count1,
                SUM(CASE WHEN se.countNumber = 2 THEN se.quantity ELSE 0 END) as count2,
                SUM(CASE WHEN se.countNumber = 3 THEN se.quantity ELSE 0 END) as count3,
                SUM(se.quantity) as total
            FROM scans_ean se
            LEFT JOIN users u ON se.userId = u.id
            LEFT JOIN zones z ON se.zoneId = z.id
            WHERE u.company = ?
            GROUP BY z.name
            ORDER BY z.name
        `;
        const [rows] = await pool.query(sql, [company]);
        res.json(rows);
    } catch (e: any) {
        res.status(500).json({ message: `Error al obtener resumen por zona: ${e.message}` });
    }
});

app.get('/api/reports/zone-summary/series', async (req, res) => {
    const { company } = req.query;
    try {
        const pool = getPool();
        const sql = `
            SELECT 
                z.name AS zoneName,
                COUNT(CASE WHEN ss.countNumber = 1 THEN ss.id ELSE NULL END) as count1,
                COUNT(CASE WHEN ss.countNumber = 2 THEN ss.id ELSE NULL END) as count2,
                COUNT(CASE WHEN ss.countNumber = 3 THEN ss.id ELSE NULL END) as count3,
                COUNT(ss.id) as total
            FROM scans_series ss
            LEFT JOIN users u ON ss.userId = u.id
            LEFT JOIN zones z ON ss.zoneId = z.id
            WHERE u.company = ?
            GROUP BY z.name
            ORDER BY z.name
        `;
        const [rows] = await pool.query(sql, [company]);
        res.json(rows);
    } catch (e: any) {
        res.status(500).json({ message: `Error al obtener resumen de series por zona: ${e.message}` });
    }
});


// Iniciar el servidor
const server = http.createServer(app);

// HOST=127.0.0.1 deja el agente accesible solo desde el mismo equipo (recomendado en el servidor).
server.listen(Number(PORT), process.env.HOST || '0.0.0.0', () => {
    console.log(`[SERVER] Agente de sincronización para ZoneScan escuchando en el puerto ${PORT}`);
    console.log(`[SERVER] Accesible en la red local en http://<IP_LOCAL_DEL_SERVIDOR>:${PORT}`);
    checkDbConnection();
});
