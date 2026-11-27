// sql-sync-agent/src/index.ts
import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import { getPool, checkDbConnection } from './database';
import { v4 as uuidv4 } from 'uuid';
import admin from 'firebase-admin';
import http from 'http'; // Importar el módulo http
import { RowDataPacket } from 'mysql2';


dotenv.config();

// --- Firebase Admin SDK Initialization ---
// Check for required environment variables
const { FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY } = process.env;

if (!FIREBASE_PROJECT_ID || !FIREBASE_CLIENT_EMAIL || !FIREBASE_PRIVATE_KEY) {
     console.warn('[FIREBASE] ADVERTENCIA: Faltan variables de entorno de Firebase para el agente (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY). La sincronización de usuarios fallará.');
} else if (admin.apps.length === 0) {
    try {
        const serviceAccount = {
            projectId: FIREBASE_PROJECT_ID,
            clientEmail: FIREBASE_CLIENT_EMAIL,
            privateKey: FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'), // Important for parsing from .env
        };
        admin.initializeApp({
            credential: admin.credential.cert(serviceAccount),
        });
        console.log('[FIREBASE] Firebase Admin SDK inicializado en el agente.');
    } catch (error: any) {
        console.error('[FIREBASE] Error al inicializar Firebase Admin SDK en el agente:', error.message);
    }
}


const app = express();
const PORT = process.env.PORT || 3050;
const API_SECRET_TOKEN = process.env.API_SECRET_TOKEN;

if (!API_SECRET_TOKEN) {
    console.error("[ERROR] La variable de entorno API_SECRET_TOKEN es obligatoria.");
    process.exit(1);
}

// --- Middlewares ---
app.use(cors());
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
app.post('/api/users/sync', async (req, res) => {
    const { id, email, name, company, role } = req.body;
    if (!id || !email) {
        return res.status(400).json({ message: "id y email son requeridos." });
    }
    
    if (admin.apps.length === 0) {
        return res.status(500).json({ message: 'Firebase Admin SDK no está inicializado en el agente.' });
    }
    
    const db = admin.firestore();
    const pool = getPool();
    
    try {
        const [rows]: any[] = await pool.query('SELECT * FROM users WHERE id = ?', [id]);
        
        let finalRole = role;
        let finalCompany = company;

        if (rows.length === 0) {
            const [[countResult]]: any[] = await pool.query('SELECT COUNT(*) as count FROM users');
            const isFirstUser = countResult.count === 0;
            finalRole = isFirstUser ? 'admin' : 'user';
            
            const sql = 'INSERT INTO users (id, name, email, company, role) VALUES (?, ?, ?, ?, ?)';
            await pool.query(sql, [id, name, email, finalCompany, finalRole]);
        } else {
            finalRole = rows[0].role;
            finalCompany = rows[0].company;
        }

        const userDocRef = db.collection('users').doc(id);
        await userDocRef.set({
            name: name,
            email: email,
            company: finalCompany,
            role: finalRole,
            createdAt: new Date().toISOString()
        }, { merge: true });

        res.status(200).json({ message: 'Usuario sincronizado con éxito en MySQL y Firestore.' });
    } catch (e: any) {
        console.error("Error in /api/users/sync:", e);
        res.status(500).json({ message: `Error al sincronizar el usuario: ${e.message}` });
    }
});

app.post('/api/users/create', async (req, res) => {
    const { name, email, password, company, role } = req.body;

    if (!name || !email || !password || !company || !role) {
        return res.status(400).json({ message: "Todos los campos son requeridos." });
    }
    
    if (admin.apps.length === 0) {
        return res.status(500).json({ message: 'Firebase Admin SDK no está inicializado.' });
    }

    let createdUserId: string | null = null;
    const db = admin.firestore();
    const pool = getPool();

    try {
        const userRecord = await admin.auth().createUser({
            email,
            password,
            displayName: name,
            emailVerified: true,
        });
        createdUserId = userRecord.uid;

        await admin.auth().setCustomUserClaims(createdUserId, { role, company });

        const sql = 'INSERT INTO users (id, name, email, company, role) VALUES (?, ?, ?, ?, ?)';
        await pool.query(sql, [createdUserId, name, email, company, role]);

        const userDocRef = db.collection('users').doc(createdUserId);
        await userDocRef.set({
            name: name,
            email: email,
            company: company,
            role: role,
            createdAt: new Date().toISOString(),
        });

        res.status(201).json({ message: `Usuario "${name}" creado exitosamente.` });
    } catch (error: any) {
        console.error("Error en /api/users/create:", error);
        if (createdUserId) {
            await admin.auth().deleteUser(createdUserId).catch(err => console.error("Error en rollback de Firebase Auth:", err));
        }
        if (error.code === 'auth/email-already-exists') {
            return res.status(409).json({ message: 'El correo electrónico ya está en uso.' });
        }
        res.status(500).json({ message: `Error al crear el usuario: ${error.message}` });
    }
});


app.post('/api/users/bulk-sync', async (req, res) => {
    const { company } = req.body;
    if (!company) {
        return res.status(400).json({ message: 'El parámetro company es requerido.' });
    }
    if (admin.apps.length === 0) {
         return res.status(500).json({ message: 'Firebase Admin SDK no está inicializado en el agente. Revisa las variables de entorno.' });
    }

    try {
        const listUsersResult = await admin.auth().listUsers(1000);
        const allFirebaseUsers = listUsersResult.users.map(u => ({
            uid: u.uid,
            displayName: u.displayName || u.email?.split('@')[0] || '',
            email: u.email || '',
        }));

        if (allFirebaseUsers.length === 0) {
            return res.status(200).json({ message: "No se encontraron usuarios en Firebase para sincronizar." });
        }
        
        const pool = getPool();
        const values = allFirebaseUsers.map(u => [u.uid, u.displayName, u.email, company, 'user']);
        
        const sql = `INSERT IGNORE INTO users (id, name, email, company, role) VALUES ?`;
        const [result] = await pool.query(sql, [values]);

        const affectedRows = (result as any).affectedRows;

        if (affectedRows > 0) {
             res.status(201).json({ message: `${affectedRows} nuevos usuarios sincronizados con éxito.` });
        } else {
             res.status(200).json({ message: "No se encontraron nuevos usuarios para sincronizar. Todos los usuarios ya están en la base de datos." });
        }

    } catch (e: any) {
        console.error("Error en /api/users/bulk-sync:", e);
        res.status(500).json({ message: `Error en la sincronización masiva de usuarios: ${e.message}` });
    }
});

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
        sql += ' ORDER BY code ASC LIMIT ?';
        params.push(Number(limit));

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
            const [ , userId, zoneId, countNumber] = sessionId.split('-');
            if (!userId || !zoneId || !countNumber) {
                return res.status(400).json({ message: 'Invalid series session ID format.' });
            }
            await pool.query('DELETE FROM scans_series WHERE userId = ? AND zoneId = ? AND countNumber = ?', [userId, zoneId, countNumber]);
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
    const pool = getPool();

    try {
        // Get the company of the user trying to scan
        const [userRows] = await pool.query<RowDataPacket[]>('SELECT company FROM users WHERE id = ?', [userId]);
        if (userRows.length === 0) {
            return res.status(404).json({ message: 'Usuario no encontrado.' });
        }
        const currentUserCompany = userRows[0].company;

        const valuesToInsert = [];
        for (const serial of serials) {
            // Check if the serial has been scanned before by ANYONE
            const [existingScans] = await pool.query<RowDataPacket[]>(`
                SELECT u.company 
                FROM scans_series ss
                JOIN users u ON ss.userId = u.id
                WHERE ss.serial = ?
            `, [serial]);

            if (existingScans.length > 0) {
                // It has been scanned. Check if the company is the same.
                const ownerCompany = existingScans[0].company;
                if (ownerCompany !== currentUserCompany) {
                    // Conflict: another company owns this serial
                    return res.status(409).json({ message: `La serie "${serial}" ya fue escaneada por otra empresa (${ownerCompany}).` });
                }
            }
             // It's a new serial, or a rescan by the same company (e.g., in a different count).
            // We also need to check for duplicates in the same count number.
            const [duplicateInCount] = await pool.query<RowDataPacket[]>('SELECT id FROM scans_series WHERE serial = ? AND countNumber = ?', [serial, countNumber]);
            if (duplicateInCount.length === 0) {
                valuesToInsert.push([serial, zoneId, userId, countNumber]);
            }
        }
        
        if (valuesToInsert.length > 0) {
            const sql = 'INSERT INTO scans_series (serial, zoneId, userId, countNumber) VALUES ?';
            await pool.query(sql, [valuesToInsert]);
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

app.get('/api/reports/sku-summary/all', async (req, res) => {
    const { company } = req.query;
    if (!company) {
        return res.status(400).json({ message: "El parámetro company es requerido." });
    }
    try {
        const pool = getPool();
        const sql = `
            SELECT 
                p.sku,
                p.description,
                MAX(p.code) as representative_code,
                p.type,
                SUM(s.quantity) as total,
                SUM(CASE WHEN s.countNumber = 1 THEN s.quantity ELSE 0 END) as count1,
                SUM(CASE WHEN s.countNumber = 2 THEN s.quantity ELSE 0 END) as count2,
                SUM(CASE WHEN s.countNumber = 3 THEN s.quantity ELSE 0 END) as count3
            FROM (
                SELECT ean as code, quantity, userId, countNumber FROM scans_ean
                UNION ALL
                SELECT serial as code, 1 as quantity, userId, countNumber FROM scans_series
            ) s
            JOIN users u ON s.userId = u.id
            JOIN products p ON s.code = p.code
            WHERE u.company = ?
            GROUP BY p.sku, p.description, p.type
        `;

        const [rows]: any[] = await pool.query(sql, [company]);
        
        const summary = rows.reduce((acc: any, row: any) => {
            if (!acc[row.sku]) {
                acc[row.sku] = {
                    sku: row.sku,
                    description: row.description,
                    ean: row.representative_code,
                    isSerial: row.type === 'serie',
                    count1: 0,
                    count2: 0,
                    count3: 0,
                    total: 0
                };
            }
            acc[row.sku].count1 += Number(row.count1 || 0);
            acc[row.sku].count2 += Number(row.count2 || 0);
            acc[row.sku].count3 += Number(row.count3 || 0);
            acc[row.sku].total += Number(row.total || 0);
            return acc;
        }, {} as Record<string, any>);
        
        res.json(Object.values(summary));
    } catch (e: any) {
        console.error("Error en /api/reports/sku-summary/all:", e);
        res.status(500).json({ message: `Error al obtener resumen por SKU: ${e.message}` });
    }
});


app.get('/api/reports/sku-summary/ean-by-zone', async (req, res) => {
    const { company, zoneId } = req.query;
    try {
        const pool = getPool();
        let sql = `
            SELECT 
                p.sku,
                p.description,
                MAX(se.ean) as ean,
                SUM(CASE WHEN se.countNumber = 1 THEN se.quantity ELSE 0 END) as count1,
                SUM(CASE WHEN se.countNumber = 2 THEN se.quantity ELSE 0 END) as count2,
                SUM(CASE WHEN se.countNumber = 3 THEN se.quantity ELSE 0 END) as count3,
                SUM(se.quantity) as total
            FROM scans_ean se
            LEFT JOIN users u ON se.userId = u.id
            LEFT JOIN products p ON se.ean = p.code
            WHERE u.company = ?
        `;
        const params: string[] = [String(company)];

        if (zoneId && zoneId !== 'all') {
            sql += ' AND se.zoneId = ?';
            params.push(String(zoneId));
        }

        sql += `
            GROUP BY p.sku, p.description
            ORDER BY p.sku
        `;
        
        const [rows] = await pool.query(sql, params);
        res.json(rows);
    } catch (e: any) {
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

server.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`[SERVER] Agente de sincronización para ZoneScan escuchando en el puerto ${PORT}`);
    console.log(`[SERVER] Accesible en la red local en http://<IP_LOCAL_DEL_SERVIDOR>:${PORT}`);
    checkDbConnection();
});

    