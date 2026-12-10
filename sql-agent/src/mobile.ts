// Rutas para la APK de colectoras. Requieren la migración sql-agent/scripts/migrate-mobile.ts.
// Solo las llama la app Next.js (rutas /api/m/*), que es quien valida el token del equipo;
// el agente sigue protegido por API_SECRET_TOKEN y escuchando solo en el servidor.
import express from 'express';
import { getPool } from './database';
import { RowDataPacket } from 'mysql2';

const MAX_BATCH = 1000;
const DEFAULT_CHANGES = 5000;
const MAX_CHANGES = 20000;

const asStr = (v: any) => (v === undefined || v === null ? '' : String(v));
const lote = (v: any) => { const s = asStr(v).trim(); return s ? s.slice(0, 50) : null; };

export type ItemStatus = 'ok' | 'ya_enviada' | 'duplicada_en_conteo' | 'otra_empresa' | 'invalida';

export function registerMobileRoutes(app: express.Express) {
    // --- Maestro: cambios desde un cursor ---------------------------------------------------
    // cursor = "<updated_at con milisegundos>|<code>" (el que devolvió la llamada anterior).
    // Sin cursor devuelve desde el principio (carga inicial paginada). Las bajas van aparte (deleted).
    app.get('/api/m/master/changes', async (req, res) => {
        try {
            const pool = getPool();
            const limit = Math.min(Math.max(Math.trunc(Number(req.query.limit)) || DEFAULT_CHANGES, 1), MAX_CHANGES);
            const cursor = asStr(req.query.cursor);
            const delSince = Math.max(Math.trunc(Number(req.query.deletedSince)) || 0, 0);
            const [[meta]]: any = await pool.query('SELECT generation FROM master_meta WHERE id = 1');

            let rows: any[];
            if (cursor) {
                const i = cursor.indexOf('|');
                const ts = cursor.slice(0, i), code = cursor.slice(i + 1);
                if (i < 0 || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}$/.test(ts)) {
                    return res.status(400).json({ message: 'Cursor inválido.' });
                }
                [rows] = await pool.query(
                    `SELECT code, sku, description, type, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s.%f') AS ts
                     FROM products WHERE updated_at > ? OR (updated_at = ? AND code > ?)
                     ORDER BY updated_at, code LIMIT ?`, [ts, ts, code, limit]) as any;
            } else {
                [rows] = await pool.query(
                    `SELECT code, sku, description, type, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s.%f') AS ts
                     FROM products ORDER BY updated_at, code LIMIT ?`, [limit]) as any;
            }
            // DATE_FORMAT %f da 6 dígitos; la columna tiene 3: se recorta para poder compararla de vuelta.
            const fix = (ts: string) => ts.slice(0, 23);
            const last = rows[rows.length - 1];
            const nextCursor = last ? `${fix(last.ts)}|${last.code}` : cursor || null;

            // Bajas. Ojo: REPLACE INTO y "Actualizar maestro" borran y vuelven a insertar, y el trigger registra
            // esas filas como bajas aunque el código siga existiendo. Solo se mandan los códigos que hoy NO están
            // en products; si no, la colectora borraría códigos vigentes.
            let deleted: { code: string }[] = [];
            let deletedSeq = delSince;
            let deletedMore = false;
            if (!cursor && delSince === 0) {
                // Carga completa desde cero: no hace falta ninguna baja anterior, se arranca desde la última.
                const [[mx]]: any = await pool.query('SELECT COALESCE(MAX(seq), 0) AS s FROM products_deleted');
                deletedSeq = Number(mx.s);
            } else {
                const [raw]: any = await pool.query(
                    'SELECT seq, code FROM products_deleted WHERE seq > ? ORDER BY seq LIMIT ?', [delSince, MAX_CHANGES]);
                if (raw.length) {
                    deletedSeq = Number(raw[raw.length - 1].seq);
                    deletedMore = raw.length === MAX_CHANGES;
                    const codes: string[] = [...new Set<string>(raw.map((d: any) => String(d.code)))];
                    const alive = new Set<string>();
                    for (let i = 0; i < codes.length; i += 5000) {
                        const part = codes.slice(i, i + 5000);
                        const [ex]: any = await pool.query('SELECT code FROM products WHERE code IN (?)', [part]);
                        for (const r of ex) alive.add(String(r.code));
                    }
                    deleted = codes.filter(c => !alive.has(c)).map(code => ({ code }));
                }
            }

            // Cuántas filas faltan bajar desde el cursor pedido (para el porcentaje de la app). Solo si se pide.
            let remaining: number | undefined;
            if (req.query.withRemaining === '1') {
                const [[c]]: any = cursor
                    ? await pool.query('SELECT COUNT(*) AS n FROM products WHERE updated_at > ? OR (updated_at = ? AND code > ?)',
                        [cursor.slice(0, cursor.indexOf('|')), cursor.slice(0, cursor.indexOf('|')), cursor.slice(cursor.indexOf('|') + 1)])
                    : await pool.query('SELECT COUNT(*) AS n FROM products');
                remaining = Number(c.n);
            }
            res.json({
                remaining,
                generation: Number(meta?.generation ?? 1),
                items: rows.map(r => ({ code: r.code, sku: r.sku, description: r.description, type: r.type })),
                cursor: nextCursor,
                more: rows.length === limit || deletedMore,
                deleted: deleted.map(d => d.code),
                deletedSeq,
            });
        } catch (e: any) {
            res.status(500).json({ message: `Error al obtener cambios del maestro: ${e.message}` });
        }
    });

    // Una sola consulta por clave: para series dadas de alta hace un momento.
    app.get('/api/m/master/lookup', async (req, res) => {
        const code = asStr(req.query.code).trim();
        if (!code) return res.status(400).json({ message: 'code es requerido.' });
        try {
            const [rows]: any = await getPool().query('SELECT code, sku, description, type FROM products WHERE code = ?', [code]);
            res.json({ product: rows[0] ?? null });
        } catch (e: any) {
            res.status(500).json({ message: `Error en la consulta: ${e.message}` });
        }
    });

    // --- Lecturas de series: idempotentes y con respuesta por ítem --------------------------
    app.post('/api/m/scans/series', async (req, res) => {
        const { userId, zoneId, countNumber, items } = req.body || {};
        if (!userId || !zoneId || !Number.isInteger(countNumber) || !Array.isArray(items)) {
            return res.status(400).json({ message: 'userId, zoneId, countNumber e items son requeridos.' });
        }
        if (items.length > MAX_BATCH) return res.status(413).json({ message: `Máximo ${MAX_BATCH} lecturas por envío.` });
        try {
            const pool = getPool();
            const [u] = await pool.query<RowDataPacket[]>('SELECT company FROM users WHERE id = ?', [userId]);
            if (!u.length) return res.status(404).json({ message: 'Usuario no encontrado.' });
            const company = u[0].company;

            const results: { clientId: string; status: ItemStatus }[] = [];
            const clean: { clientId: string; serial: string; lote: string | null }[] = [];
            for (const it of items) {
                const clientId = asStr(it?.clientId).trim(), serial = asStr(it?.serial).trim();
                if (!clientId || clientId.length > 36 || !serial) { results.push({ clientId, status: 'invalida' }); continue; }
                clean.push({ clientId, serial, lote: lote(it.lote) });
            }
            if (clean.length) {
                const ids = clean.map(c => c.clientId), serials = [...new Set(clean.map(c => c.serial))];
                // 3 consultas por lote (en vez de 2 por serie).
                const [sent]: any = await pool.query('SELECT client_id FROM scans_series WHERE client_id IN (?)', [ids]);
                const alreadySent = new Set<string>(sent.map((r: any) => r.client_id));
                const [owners]: any = await pool.query(
                    `SELECT DISTINCT ss.serial, u.company FROM scans_series ss JOIN users u ON ss.userId = u.id WHERE ss.serial IN (?)`, [serials]);
                const foreign = new Map<string, string>();
                for (const o of owners) if (o.company !== company) foreign.set(o.serial, o.company);
                const [dups]: any = await pool.query(
                    'SELECT serial FROM scans_series WHERE countNumber = ? AND serial IN (?)', [countNumber, serials]);
                const inCount = new Set<string>(dups.map((d: any) => d.serial));

                const toInsert: any[][] = [];
                const seen = new Set<string>();
                for (const c of clean) {
                    if (alreadySent.has(c.clientId)) { results.push({ clientId: c.clientId, status: 'ya_enviada' }); continue; }
                    if (foreign.has(c.serial)) { results.push({ clientId: c.clientId, status: 'otra_empresa' }); continue; }
                    if (inCount.has(c.serial) || seen.has(c.serial)) { results.push({ clientId: c.clientId, status: 'duplicada_en_conteo' }); continue; }
                    seen.add(c.serial);
                    toInsert.push([c.serial, zoneId, userId, countNumber, c.clientId, c.lote]);
                    results.push({ clientId: c.clientId, status: 'ok' });
                }
                if (toInsert.length) {
                    // IGNORE: si dos equipos mandan la misma serie a la vez, gana la clave única (serial, conteo, zona).
                    await pool.query('INSERT IGNORE INTO scans_series (serial, zoneId, userId, countNumber, client_id, lote) VALUES ?', [toInsert]);
                }
            }
            res.status(201).json({ results });
        } catch (e: any) {
            console.error('Error en /api/m/scans/series:', e);
            res.status(500).json({ message: `Error al guardar series: ${e.message}` });
        }
    });

    // --- Lecturas EAN / MP: idempotentes por client_id ---------------------------------------
    app.post('/api/m/scans/ean', async (req, res) => {
        const { userId, zoneId, countNumber, sessionId, kind, items } = req.body || {};
        if (!userId || !zoneId || !Number.isInteger(countNumber) || !sessionId || !Array.isArray(items)) {
            return res.status(400).json({ message: 'userId, zoneId, countNumber, sessionId e items son requeridos.' });
        }
        if (kind !== 'ean' && kind !== 'mp') return res.status(400).json({ message: "kind debe ser 'ean' o 'mp'." });
        if (items.length > MAX_BATCH) return res.status(413).json({ message: `Máximo ${MAX_BATCH} lecturas por envío.` });
        try {
            const pool = getPool();
            const results: { clientId: string; status: ItemStatus }[] = [];
            const clean: { clientId: string; ean: string; qty: number; lote: string | null }[] = [];
            for (const it of items) {
                const clientId = asStr(it?.clientId).trim(), ean = asStr(it?.ean).trim(), qty = Number(it?.quantity);
                if (!clientId || clientId.length > 36 || !ean || !Number.isFinite(qty) || qty <= 0 || qty >= 1e9) {
                    results.push({ clientId, status: 'invalida' }); continue;
                }
                clean.push({ clientId, ean, qty: Math.round(qty * 1000) / 1000, lote: lote(it.lote) });
            }
            if (clean.length) {
                const [sent]: any = await pool.query('SELECT client_id FROM scans_ean WHERE client_id IN (?)', [clean.map(c => c.clientId)]);
                const alreadySent = new Set<string>(sent.map((r: any) => r.client_id));
                const toInsert: any[][] = [];
                for (const c of clean) {
                    if (alreadySent.has(c.clientId)) { results.push({ clientId: c.clientId, status: 'ya_enviada' }); continue; }
                    toInsert.push([c.ean, c.qty, zoneId, userId, countNumber, sessionId, c.clientId, c.lote, kind]);
                    results.push({ clientId: c.clientId, status: 'ok' });
                }
                if (toInsert.length) {
                    await pool.query('INSERT IGNORE INTO scans_ean (ean, quantity, zoneId, userId, countNumber, sessionId, client_id, lote, kind) VALUES ?', [toInsert]);
                }
            }
            res.status(201).json({ results });
        } catch (e: any) {
            console.error('Error en /api/m/scans/ean:', e);
            res.status(500).json({ message: `Error al guardar lecturas: ${e.message}` });
        }
    });

    // --- Correcciones desde la colectora: solo lecturas propias, por client_id ---------------
    // Anular: idempotente (si ya no está, responde deleted 0).
    app.post('/api/m/scans/void', async (req, res) => {
        const { userId, kind, clientId } = req.body || {};
        const id = asStr(clientId).trim();
        if (!userId || !id || !['series', 'ean', 'mp'].includes(kind)) return res.status(400).json({ message: 'userId, kind y clientId son requeridos.' });
        try {
            const table = kind === 'series' ? 'scans_series' : 'scans_ean';
            const [r]: any = await getPool().query(`DELETE FROM ${table} WHERE client_id = ? AND userId = ?`, [id, userId]);
            res.json({ deleted: r.affectedRows });
        } catch (e: any) { res.status(500).json({ message: `Error al anular la lectura: ${e.message}` }); }
    });

    app.post('/api/m/scans/ean/quantity', async (req, res) => {
        const { userId, clientId } = req.body || {};
        const id = asStr(clientId).trim(), qty = Number(req.body?.quantity);
        if (!userId || !id || !Number.isFinite(qty) || qty <= 0 || qty >= 1e9) return res.status(400).json({ message: 'userId, clientId y una cantidad válida son requeridos.' });
        try {
            const [r]: any = await getPool().query('UPDATE scans_ean SET quantity = ? WHERE client_id = ? AND userId = ?', [Math.round(qty * 1000) / 1000, id, userId]);
            if (!r.affectedRows) return res.status(404).json({ message: 'La lectura no está en el servidor.' });
            res.json({ ok: true });
        } catch (e: any) { res.status(500).json({ message: `Error al corregir la cantidad: ${e.message}` }); }
    });

    // --- Equipos ------------------------------------------------------------------------------
    app.post('/api/m/devices/register', async (req, res) => {
        const { id, name, userId, appVersion } = req.body || {};
        if (!id || !userId) return res.status(400).json({ message: 'id y userId son requeridos.' });
        try {
            const [r]: any = await getPool().query(
                `INSERT INTO devices (id, name, user_id, app_version, last_seen) VALUES (?, ?, ?, ?, NOW())
                 ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), name = VALUES(name),
                   app_version = VALUES(app_version), last_seen = NOW()`,
                [String(id).slice(0, 36), asStr(name).slice(0, 100) || 'Colectora', userId, asStr(appVersion).slice(0, 20) || null]);
            const [[d]]: any = await getPool().query('SELECT revoked FROM devices WHERE id = ?', [id]);
            res.json({ revoked: !!d?.revoked, affected: r.affectedRows });
        } catch (e: any) {
            res.status(500).json({ message: `Error al registrar el equipo: ${e.message}` });
        }
    });

    app.get('/api/m/devices/:id/status', async (req, res) => {
        try {
            const [rows]: any = await getPool().query('SELECT revoked FROM devices WHERE id = ?', [req.params.id]);
            if (!rows[0]) return res.status(404).json({ message: 'Equipo no registrado.' });
            res.json({ revoked: !!rows[0].revoked });
        } catch (e: any) {
            res.status(500).json({ message: e.message });
        }
    });

    // El equipo informa su estado (para monitoreo desde la web).
    app.post('/api/m/devices/:id/heartbeat', async (req, res) => {
        const { appVersion, masterGeneration, masterCursor, pendingScans } = req.body || {};
        try {
            await getPool().query(
                `UPDATE devices SET last_seen = NOW(), app_version = COALESCE(?, app_version), master_generation = ?,
                   master_cursor = ?, pending_scans = ? WHERE id = ?`,
                [appVersion ?? null, masterGeneration ?? null, masterCursor ?? null, pendingScans ?? null, req.params.id]);
            res.json({ ok: true });
        } catch (e: any) {
            res.status(500).json({ message: e.message });
        }
    });

    // Lecturas de series de una zona y conteo desde un id (para ver lo que leyeron otros equipos).
    app.get('/api/m/sessions/reads', async (req, res) => {
        const zoneId = asStr(req.query.zoneId), count = Math.trunc(Number(req.query.count)), since = Math.max(Math.trunc(Number(req.query.since)) || 0, 0);
        if (!zoneId || !Number.isInteger(count)) return res.status(400).json({ message: 'zoneId y count son requeridos.' });
        try {
            const [rows]: any = await getPool().query(
                'SELECT id, serial FROM scans_series WHERE zoneId = ? AND countNumber = ? AND id > ? ORDER BY id LIMIT 5000', [zoneId, count, since]);
            res.json({ items: rows.map((r: any) => ({ id: Number(r.id), serial: r.serial })), last: rows.length ? Number(rows[rows.length - 1].id) : since, more: rows.length === 5000 });
        } catch (e: any) {
            res.status(500).json({ message: `Error al leer la sesión: ${e.message}` });
        }
    });

    // Administración de equipos (la usa la pantalla web "Colectoras").
    app.get('/api/m/devices', async (req, res) => {
        const company = asStr(req.query.company);
        try {
            const [rows]: any = await getPool().query(
                `SELECT d.id, d.name, d.app_version AS appVersion, d.master_generation AS masterGeneration, d.pending_scans AS pendingScans,
                        d.revoked, d.created_at AS createdAt, d.last_seen AS lastSeen, u.name AS userName
                 FROM devices d LEFT JOIN users u ON u.id = d.user_id
                 WHERE (? = '' OR u.company = ?) ORDER BY d.last_seen DESC`, [company, company]);
            res.json(rows.map((r: any) => ({ ...r, revoked: !!r.revoked })));
        } catch (e: any) {
            res.status(500).json({ message: `Error al listar equipos: ${e.message}` });
        }
    });

    app.post('/api/m/devices/:id/revoke', async (req, res) => {
        try {
            const [r]: any = await getPool().query('UPDATE devices SET revoked = ? WHERE id = ?', [req.body?.revoked === false ? 0 : 1, req.params.id]);
            if (!r.affectedRows) return res.status(404).json({ message: 'Equipo no encontrado.' });
            res.json({ ok: true });
        } catch (e: any) {
            res.status(500).json({ message: e.message });
        }
    });
}
