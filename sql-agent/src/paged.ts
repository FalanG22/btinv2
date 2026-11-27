// Endpoints paginados y resumidos: el navegador recibe solo lo que muestra
// (una página, o el resumen de sesiones) en vez de todos los escaneos.
import express from 'express';
import { getPool } from './database';

const MAX_PAGE_SIZE = 200;

/** page/pageSize desde la query. pageSize=0 => todo (para exportar). */
function paging(q: any) {
    const page = Math.max(1, Math.trunc(Number(q.page)) || 1);
    const raw = Math.trunc(Number(q.pageSize));
    const all = raw === 0;
    const pageSize = all ? 0 : Math.min(Math.max(raw || 15, 1), MAX_PAGE_SIZE);
    return { page, pageSize, all, offset: (page - 1) * pageSize };
}

const likeTerm = (s: any) => `%${String(s).replace(/[\\%_]/g, (c) => '\\' + c)}%`;

async function pagedQuery(baseSql: string, baseParams: any[], where: string[], whereParams: any[], orderBy: string, q: any) {
    const { page, pageSize, all, offset } = paging(q);
    const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const params = [...baseParams, ...whereParams];
    // Una sola pasada: SQL_CALC_FOUND_ROWS + FOUND_ROWS() en la misma conexión (MySQL 5.7).
    const conn = await getPool().getConnection();
    try {
        const [rows]: any = await conn.query(
            `SELECT SQL_CALC_FOUND_ROWS * FROM (${baseSql}) t ${filter} ORDER BY ${orderBy}${all ? '' : ' LIMIT ? OFFSET ?'}`,
            all ? params : [...params, pageSize, offset],
        );
        const [[{ total }]]: any = await conn.query('SELECT FOUND_ROWS() AS total');
        return { rows, total: Number(total), page, pageSize };
    } finally {
        conn.release();
    }
}

const parseGroup = (s: string | null) => (s ? JSON.parse(`[${s}]`) : []);

export function registerPagedRoutes(app: express.Express) {
    // Historial de escaneos de series (por empresa), con búsqueda.
    app.get('/api/paged/serial-scans', async (req, res) => {
        const { company, search } = req.query;
        if (!company) return res.status(400).json({ message: 'El parámetro company es requerido.' });
        try {
            const base = `
                SELECT ss.id, ss.serial, p.sku, p.description, ss.countNumber,
                       z.name AS zoneName, u.name AS userName, u.company AS userCompany, ss.scannedAt
                FROM scans_series ss
                JOIN users u ON ss.userId = u.id
                LEFT JOIN zones z ON ss.zoneId = z.id
                LEFT JOIN products p ON ss.serial = p.code
                WHERE u.company = ?`;
            const where: string[] = [], wp: any[] = [];
            if (search) {
                where.push('(t.serial LIKE ? OR t.description LIKE ? OR t.zoneName LIKE ? OR t.userName LIKE ?)');
                const s = likeTerm(search); wp.push(s, s, s, s);
            }
            res.json(await pagedQuery(base, [company], where, wp, 't.scannedAt DESC, t.id DESC', req.query));
        } catch (e: any) {
            res.status(500).json({ message: `Error al obtener historial de series: ${e.message}` });
        }
    });

    // Auditoría de series: una fila por serie con sus conteos, filtros de estado y búsqueda.
    app.get('/api/paged/series-audit', async (req, res) => {
        const { company, search, filter } = req.query;
        if (!company) return res.status(400).json({ message: 'El parámetro company es requerido.' });
        try {
            const scan = (n: number) =>
                // CAST a texto: en MySQL 5.7 GROUP_CONCAT(DISTINCT <JSON>) devuelve cadenas vacías.
                `CASE WHEN ss.countNumber = ${n} THEN CAST(JSON_OBJECT('user', u.name, 'zone', z.name, 'date', ss.scannedAt) AS CHAR) END`;
            // c1n/c2n: filas por conteo. Equivale a contar escaneos distintos porque scans_series
            // tiene clave única (serial, countNumber, zoneId).
            // Agregado liviano (sin JSON) para filtrar, contar y paginar; el JSON se arma
            // después solo para las series de la página.
            const base = `
                SELECT ss.serial, p.sku,
                    SUM(ss.countNumber = 1) AS c1n,
                    SUM(ss.countNumber = 2) AS c2n,
                    MIN(CASE WHEN ss.countNumber = 1 THEN z.name END) AS c1zone,
                    MIN(CASE WHEN ss.countNumber = 2 THEN z.name END) AS c2zone
                FROM scans_series ss
                JOIN users u ON ss.userId = u.id
                LEFT JOIN zones z ON ss.zoneId = z.id
                LEFT JOIN products p ON ss.serial = p.code
                WHERE u.company = ?
                GROUP BY ss.serial, p.sku`;
            const where: string[] = [], wp: any[] = [];
            // Mismas reglas que tenía el filtro en el navegador.
            if (filter === 'missing_c1') where.push('t.c1n = 0 AND t.c2n > 0');
            else if (filter === 'missing_c2') where.push('t.c1n > 0 AND t.c2n = 0');
            else if (filter === 'needs_c3') where.push('t.c1n = 1 AND t.c2n = 1 AND NOT (t.c1zone <=> t.c2zone)');
            if (search) {
                where.push('(t.serial LIKE ? OR t.sku LIKE ?)');
                const s = likeTerm(search); wp.push(s, s);
            }
            const result = await pagedQuery(base, [company], where, wp, 't.serial', req.query);
            const serials = [...new Set(result.rows.map((r: any) => r.serial))];
            const groups = new Map<string, any>();
            if (serials.length) {
                const [detail]: any = await getPool().query(`
                    SELECT ss.serial, p.sku,
                        GROUP_CONCAT(DISTINCT ${scan(1)}) AS C1,
                        GROUP_CONCAT(DISTINCT ${scan(2)}) AS C2,
                        GROUP_CONCAT(DISTINCT ${scan(3)}) AS C3
                    FROM scans_series ss
                    LEFT JOIN users u ON ss.userId = u.id
                    LEFT JOIN zones z ON ss.zoneId = z.id
                    LEFT JOIN products p ON ss.serial = p.code
                    WHERE u.company = ? AND ss.serial IN (?)
                    GROUP BY ss.serial, p.sku`, [company, serials]);
                for (const d of detail) groups.set(`${d.serial}\u0000${d.sku}`, d);
            }
            result.rows = result.rows.map((r: any) => {
                const d = groups.get(`${r.serial}\u0000${r.sku}`) || {};
                return { key: r.serial, serial: r.serial, sku: r.sku, C1: parseGroup(d.C1), C2: parseGroup(d.C2), C3: parseGroup(d.C3) };
            });
            res.json(result);
        } catch (e: any) {
            res.status(500).json({ message: `Error al obtener la auditoría de series: ${e.message}` });
        }
    });

    // Resumen de sesiones (sin el detalle de cada escaneo), por empresa o por usuario.
    app.get('/api/sessions/summary', async (req, res) => {
        const { company, userId } = req.query;
        if (!company && !userId) return res.status(400).json({ message: 'Se requiere company o userId.' });
        const byUser = !!userId;
        const cond = byUser ? 'x.userId = ?' : 'u.company = ?';
        const arg = byUser ? userId : company;
        try {
            const pool = getPool();
            const [ean]: any = await pool.query(`
                SELECT x.sessionId AS id, 'ean' AS type, MAX(u.name) AS userName, MAX(x.zoneId) AS zoneId,
                       MAX(z.name) AS zoneName, MAX(x.countNumber) AS countNumber, MAX(x.syncDate) AS lastScanDate,
                       SUM(x.quantity) AS itemCount, COUNT(*) AS articleTypes
                FROM scans_ean x
                LEFT JOIN users u ON x.userId = u.id
                LEFT JOIN zones z ON x.zoneId = z.id
                WHERE ${cond} AND x.sessionId IS NOT NULL AND x.sessionId <> ''
                GROUP BY x.sessionId`, [arg]);
            const [series]: any = await pool.query(`
                SELECT x.userId, x.zoneId, x.countNumber, 'serie' AS type, MAX(u.name) AS userName,
                       MAX(z.name) AS zoneName, MAX(x.scannedAt) AS lastScanDate,
                       COUNT(*) AS itemCount, COUNT(*) AS articleTypes
                FROM scans_series x
                ${byUser ? 'LEFT' : ''} JOIN users u ON x.userId = u.id
                LEFT JOIN zones z ON x.zoneId = z.id
                WHERE ${cond}
                GROUP BY x.userId, x.zoneId, x.countNumber`, [arg]);
            const rows = [
                ...ean.map((r: any) => ({ ...r, itemCount: Number(r.itemCount), articleTypes: Number(r.articleTypes) })),
                ...series.map((r: any) => ({ ...r, itemCount: Number(r.itemCount), articleTypes: Number(r.articleTypes) })),
            ].sort((a, b) => new Date(b.lastScanDate).getTime() - new Date(a.lastScanDate).getTime());
            res.json(rows);
        } catch (e: any) {
            res.status(500).json({ message: `Error al obtener sesiones: ${e.message}` });
        }
    });

    // Detalle de una sesión (se pide al abrir el diálogo "Ver detalles").
    app.get('/api/sessions/details', async (req, res) => {
        const { type, sessionId, userId, zoneId, countNumber } = req.query;
        try {
            const pool = getPool();
            if (type === 'ean') {
                if (!sessionId) return res.status(400).json({ message: 'sessionId es requerido.' });
                const [rows]: any = await pool.query(`
                    SELECT x.ean AS code, x.quantity, p.sku, p.description
                    FROM scans_ean x LEFT JOIN products p ON x.ean = p.code
                    WHERE x.sessionId = ? ORDER BY x.id`, [sessionId]);
                return res.json(rows.map((r: any) => ({ ...r, quantity: Number(r.quantity) })));
            }
            if (type === 'serie') {
                if (!userId || !countNumber) return res.status(400).json({ message: 'userId y countNumber son requeridos.' });
                const [rows]: any = await pool.query(`
                    SELECT x.serial AS code, 1 AS quantity, p.sku, p.description
                    FROM scans_series x LEFT JOIN products p ON x.serial = p.code
                    WHERE x.userId = ? AND x.zoneId <=> ? AND x.countNumber = ?
                    ORDER BY x.scannedAt DESC`, [userId, zoneId || null, Number(countNumber)]);
                return res.json(rows);
            }
            res.status(400).json({ message: 'type debe ser ean o serie.' });
        } catch (e: any) {
            res.status(500).json({ message: `Error al obtener el detalle: ${e.message}` });
        }
    });
}
