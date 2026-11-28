
// sql-sync-agent/src/index.ts
import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import { getPool, checkDbConnection } from './database';
import { v4 as uuidv4 } from 'uuid';
import admin from 'firebase-admin';
import http from 'http';
import { RowDataPacket } from 'mysql2';

dotenv.config();

// --- Firebase Admin SDK Initialization ---
const { FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY } = process.env;

if (!FIREBASE_PROJECT_ID || !FIREBASE_CLIENT_EMAIL || !FIREBASE_PRIVATE_KEY) {
     console.warn('[FIREBASE] ADVERTENCIA: Faltan variables de entorno de Firebase.');
} else if (admin.apps.length === 0) {
    try {
        const serviceAccount = {
            projectId: FIREBASE_PROJECT_ID,
            clientEmail: FIREBASE_CLIENT_EMAIL,
            privateKey: FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
        };
        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount),
        });
        console.log('[FIREBASE] Firebase Admin SDK inicializado.');
    } catch (error: any) {
        console.error('[FIREBASE] Error:', error.message);
    }
}

const app = express();
const PORT = process.env.PORT || 3050;
const API_SECRET_TOKEN = process.env.API_SECRET_TOKEN;

if (!API_SECRET_TOKEN) {
    console.error("[ERROR] API_SECRET_TOKEN es obligatoria.");
    process.exit(1);
}

app.use(cors());
app.use(express.json({ limit: '50mb' }));

const authenticateToken = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token || token !== API_SECRET_TOKEN) {
        return res.status(403).json({ message: "No autorizado." });
    }
    next();
};

app.use('/api', authenticateToken);

app.get('/', (req, res) => { res.status(200).send("Agente activo."); });
app.get('/api/health', async (req, res) => {
    const isDbConnected = await checkDbConnection();
    res.status(isDbConnected ? 200 : 500).json({ status: isDbConnected ? 'ok' : 'error' });
});

// --- RUTAS DE USUARIOS ---
app.post('/api/users/sync', async (req, res) => {
    const { id, email, name, company, role } = req.body;
    const db = admin.firestore();
    const pool = getPool();
    try {
        const [rows]: any[] = await pool.query('SELECT * FROM users WHERE id = ?', [id]);
        if (rows.length === 0) {
            await pool.query('INSERT INTO users (id, name, email, company, role) VALUES (?, ?, ?, ?, ?)', [id, name, email, company, role]);
        }
        await db.collection('users').doc(id).set({ name, email, company, role, createdAt: new Date().toISOString() }, { merge: true });
        res.status(200).json({ message: 'Sincronizado.' });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
});

// --- RUTAS DE PRODUCTOS ---
app.get('/api/products', async (req, res) => {
    const { type, search, lastDocId, limit = 1000 } = req.query;
    try {
        const pool = getPool();
        let sql = 'SELECT * FROM products WHERE 1=1';
        const params: any[] = [];
        if (type) { sql += ' AND type = ?'; params.push(type); }
        if (search) { sql += ' AND (code LIKE ? OR sku LIKE ? OR description LIKE ?)'; const s = `%${search}%`; params.push(s, s, s); }
        if (lastDocId) { sql += ' AND code > ?'; params.push(lastDocId); }
        sql += ' ORDER BY code ASC LIMIT ?'; params.push(Number(limit));
        const [rows] = await pool.query(sql, params);
        res.json(rows);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
});

app.post('/api/products/batch', async (req, res) => {
    const { products, type } = req.body;
    try {
        const pool = getPool();
        const values = products.map((p: any) => [p.code, p.sku, p.description, type]);
        const sql = 'INSERT INTO products (code, sku, description, type) VALUES ? ON DUPLICATE KEY UPDATE sku=VALUES(sku), description=VALUES(description), type=VALUES(type)';
        const [result] = await pool.query(sql, [values]);
        res.status(201).json({ message: 'Importados.', count: (result as any).affectedRows });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
});

// --- RUTAS DE ZONAS ---
app.get('/api/zones', async (req, res) => {
    const { company } = req.query;
    try {
        const pool = getPool();
        const [rows] = await pool.query('SELECT * FROM zones WHERE company = ? ORDER BY name ASC', [company]);
        res.json(rows);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
});

// --- RUTAS DE ESCANEOS ---
app.post('/api/scans/ean-batch', async (req, res) => {
    const { userId, scans, zoneId, countNumber } = req.body;
    const sessionId = uuidv4();
    try {
        const pool = getPool();
        const values = scans.map((s: any) => [s.ean, s.quantity, zoneId, userId, countNumber, sessionId]);
        await pool.query('INSERT INTO scans_ean (ean, quantity, zoneId, userId, countNumber, sessionId) VALUES ?', [values]);
        res.status(201).json({ message: 'EAN Guardado.' });
    } catch(e: any) { res.status(500).json({ message: e.message }); }
});

app.post('/api/scans/series-batch', async (req, res) => {
    const { userId, serials, zoneId, countNumber } = req.body;
    const pool = getPool();
    try {
        const [u]: any = await pool.query('SELECT company FROM users WHERE id = ?', [userId]);
        const company = u[0].company;
        const values = [];
        for (const s of serials) {
            const [ex]: any = await pool.query('SELECT u.company FROM scans_series ss JOIN users u ON ss.userId = u.id WHERE ss.serial = ?', [s]);
            if (ex.length > 0 && ex[0].company !== company) return res.status(409).json({ message: `Serie "${s}" de otra empresa (${ex[0].company}).` });
            const [dup]: any = await pool.query('SELECT id FROM scans_series WHERE serial = ? AND countNumber = ?', [s, countNumber]);
            if (dup.length === 0) values.push([s, zoneId, userId, countNumber]);
        }
        if (values.length > 0) await pool.query('INSERT INTO scans_series (serial, zoneId, userId, countNumber) VALUES ?', [values]);
        res.status(201).json({ message: 'Series Guardadas.' });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
});

// --- REPORTES Y AUDITORÍA ---
app.get('/api/reports/sku-summary/all', async (req, res) => {
    const { company } = req.query;
    try {
        const pool = getPool();
        // Lógica de Auditoría Granular: Procesamos cada código individualmente
        const sql = `
            SELECT 
                p.sku, p.description, p.code, p.type,
                SUM(CASE WHEN s.countNumber = 1 THEN s.quantity ELSE 0 END) as c1,
                SUM(CASE WHEN s.countNumber = 2 THEN s.quantity ELSE 0 END) as c2,
                SUM(CASE WHEN s.countNumber = 3 THEN s.quantity ELSE 0 END) as c3
            FROM (
                SELECT ean as code, quantity, userId, countNumber FROM scans_ean
                UNION ALL
                SELECT serial as code, 1 as quantity, userId, countNumber FROM scans_series
            ) s
            JOIN users u ON s.userId = u.id
            JOIN products p ON s.code = p.code
            WHERE u.company = ?
            GROUP BY p.sku, p.description, p.type, p.code
        `;
        const [rows]: any[] = await pool.query(sql, [company]);
        const summary = rows.reduce((acc: any, row: any) => {
            const key = `${row.sku}-${row.type}`;
            if (!acc[key]) acc[key] = { sku: row.sku, description: row.description, isSerial: row.type === 'serie', count1: 0, count2: 0, count3: 0, finalCount: 0 };
            
            const q1 = Number(row.c1 || 0);
            const q2 = Number(row.c2 || 0);
            const q3 = Number(row.c3 || 0);
            
            acc[key].count1 += q1;
            acc[key].count2 += q2;
            acc[key].count3 += q3;

            // Auditoría item por item
            if (q3 > 0) acc[key].finalCount += q3;
            else if (q1 > 0 && q1 === q2) acc[key].finalCount += q1;
            
            return acc;
        }, {});
        res.json(Object.values(summary));
    } catch (e: any) { res.status(500).json({ message: e.message }); }
});

app.get('/api/reports/sku-summary/by-zone', async (req, res) => {
    const { company, zoneId } = req.query;
    try {
        const pool = getPool();
        let sql = `
            SELECT 
                p.sku, p.description, p.code, p.type,
                SUM(CASE WHEN s.countNumber = 1 THEN s.quantity ELSE 0 END) as c1,
                SUM(CASE WHEN s.countNumber = 2 THEN s.quantity ELSE 0 END) as c2,
                SUM(CASE WHEN s.countNumber = 3 THEN s.quantity ELSE 0 END) as c3
            FROM (
                SELECT ean as code, quantity, userId, countNumber, zoneId FROM scans_ean
                UNION ALL
                SELECT serial as code, 1 as quantity, userId, countNumber, zoneId FROM scans_series
            ) s
            JOIN users u ON s.userId = u.id
            JOIN products p ON s.code = p.code
            WHERE u.company = ?
        `;
        const params: any[] = [company];
        if (zoneId && zoneId !== 'all') { sql += ' AND s.zoneId = ?'; params.push(zoneId); }
        sql += ' GROUP BY p.sku, p.description, p.type, p.code';
        
        const [rows]: any[] = await pool.query(sql, params);
        const summary = rows.reduce((acc: any, row: any) => {
            const key = `${row.sku}-${row.type}`;
            if (!acc[key]) acc[key] = { sku: row.sku, description: row.description, isSerial: row.type === 'serie', count1: 0, count2: 0, count3: 0, finalCount: 0 };
            
            const q1 = Number(row.c1 || 0);
            const q2 = Number(row.c2 || 0);
            const q3 = Number(row.c3 || 0);
            
            acc[key].count1 += q1;
            acc[key].count2 += q2;
            acc[key].count3 += q3;

            if (q3 > 0) acc[key].finalCount += q3;
            else if (q1 > 0 && q1 === q2) acc[key].finalCount += q1;
            
            return acc;
        }, {});
        res.json(Object.values(summary));
    } catch (e: any) { res.status(500).json({ message: e.message }); }
});

app.get('/api/reports/counts-report/series', async (req, res) => {
    const { company } = req.query;
    try {
        const pool = getPool();
        const sql = `
            SELECT
                ss.serial, p.sku,
                GROUP_CONCAT(DISTINCT CASE WHEN ss.countNumber = 1 THEN JSON_OBJECT('user', u.name, 'zone', z.name) END) AS C1,
                GROUP_CONCAT(DISTINCT CASE WHEN ss.countNumber = 2 THEN JSON_OBJECT('user', u.name, 'zone', z.name) END) AS C2,
                GROUP_CONCAT(DISTINCT CASE WHEN ss.countNumber = 3 THEN JSON_OBJECT('user', u.name, 'zone', z.name) END) AS C3
            FROM scans_series ss
            LEFT JOIN users u ON ss.userId = u.id
            LEFT JOIN zones z ON ss.zoneId = z.id
            LEFT JOIN products p ON ss.serial = p.code
            WHERE u.company = ?
            GROUP BY ss.serial, p.sku
            ORDER BY ss.serial
        `;
        const [rows]: any[] = await pool.query(sql, [company]);
        const data = rows.map((row: any) => ({
            key: row.serial, serial: row.serial, sku: row.sku,
            C1: row.C1 ? JSON.parse(`[${row.C1}]`) : [],
            C2: row.C2 ? JSON.parse(`[${row.C2}]`) : [],
            C3: row.C3 ? JSON.parse(`[${row.C3}]`) : [],
        }));
        res.json(data);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
});

app.get('/api/dashboard-stats/:userId', async (req, res) => {
    const { userId } = req.params;
    try {
        const pool = getPool();
        const [u]: any = await pool.query('SELECT company FROM users WHERE id = ?', [userId]);
        const comp = u[0].company;
        const [[ean]]: any = await pool.query('SELECT SUM(quantity) as t FROM scans_ean se JOIN users u ON se.userId = u.id WHERE u.company = ?', [comp]);
        const [[ser]]: any = await pool.query('SELECT COUNT(ss.id) as t FROM scans_series ss JOIN users u ON ss.userId = u.id WHERE u.company = ?', [comp]);
        const [[zon]]: any = await pool.query('SELECT COUNT(id) as t FROM zones WHERE company = ?', [comp]);
        const [[prod]]: any = await pool.query('SELECT COUNT(code) as t FROM products');
        res.json({ eanScansTotal: ean.t || 0, seriesScansTotal: ser.t || 0, activeZones: zon.t || 0, totalItems: prod.t || 0 });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
});

const server = http.createServer(app);
server.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`[SERVER] Escuchando en puerto ${PORT}`);
    checkDbConnection();
});
