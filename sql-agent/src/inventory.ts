// Gestión del inventario: archivo y cierre, series fuera del maestro, stock teórico con diferencias
// y avance del conteo. Requiere la migración sql-agent/scripts/migrate-inventario.ts.
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getPool } from './database';

const asStr = (v: any) => (v === undefined || v === null ? '' : String(v));
/** Igual que la colectora y la pantalla de series: sin saltos de línea y sin ceros a la izquierda. */
export const normalizeSerial = (s: any) => asStr(s).replace(/[\r\n\t]+/g, '').trim().replace(/^0+/, '');

// Todas las lecturas de la empresa en una sola forma. Las series cuentan 1 cada una.
// ts: EAN guarda syncDate (momento del envío); series, scannedAt.
const READS = `
    SELECT se.ean AS code, se.quantity AS qty, se.userId, se.countNumber, se.zoneId, se.syncDate AS ts, 'ean' AS src FROM scans_ean se
    UNION ALL
    SELECT ss.serial AS code, 1 AS qty, ss.userId, ss.countNumber, ss.zoneId, ss.scannedAt AS ts, 'serie' AS src FROM scans_series ss`;

// --- Diferencias contra el stock teórico ------------------------------------------------------

export type DiffStatus = 'ok' | 'faltante' | 'sobrante' | 'sku_distinto';
export type DiffRow = {
    serial: string; status: DiffStatus; skuTeorico: string | null; skuContado: string | null;
    description: string | null; counts: string | null; zones: string | null;
};

/**
 * Cruza el stock teórico (serie, SKU) con las series leídas. Una serie cuenta como encontrada si se
 * leyó en cualquier conteo. Si la serie leída no está en el maestro, se toma el SKU del teórico.
 */
export function buildDiff(
    theo: { serial: string; sku: string; description: string | null }[],
    found: { serial: string; sku: string | null; description: string | null; counts: string | null; zones: string | null }[],
): DiffRow[] {
    const byFound = new Map(found.map(f => [f.serial, f]));
    const rows: DiffRow[] = [];
    const seen = new Set<string>();
    for (const t of theo) {
        seen.add(t.serial);
        const f = byFound.get(t.serial);
        if (!f) {
            rows.push({ serial: t.serial, status: 'faltante', skuTeorico: t.sku, skuContado: null, description: t.description, counts: null, zones: null });
            continue;
        }
        const status: DiffStatus = f.sku && f.sku !== t.sku ? 'sku_distinto' : 'ok';
        rows.push({ serial: t.serial, status, skuTeorico: t.sku, skuContado: f.sku ?? t.sku, description: f.description ?? t.description, counts: f.counts, zones: f.zones });
    }
    for (const f of found) {
        if (seen.has(f.serial)) continue;
        rows.push({ serial: f.serial, status: 'sobrante', skuTeorico: null, skuContado: f.sku, description: f.description, counts: f.counts, zones: f.zones });
    }
    return rows;
}

export type SkuDiff = { sku: string; description: string | null; teorico: number; contado: number; ok: number; faltantes: number; sobrantes: number; diferencia: number };

/** Resumen por SKU. Una serie con SKU distinto resta en el SKU teórico y suma en el contado. */
export function diffBySku(rows: DiffRow[]): SkuDiff[] {
    const m = new Map<string, SkuDiff>();
    const get = (sku: string | null, desc: string | null) => {
        const k = sku || '(sin maestro)';
        let r = m.get(k);
        if (!r) { r = { sku: k, description: desc, teorico: 0, contado: 0, ok: 0, faltantes: 0, sobrantes: 0, diferencia: 0 }; m.set(k, r); }
        if (!r.description && desc) r.description = desc;
        return r;
    };
    for (const r of rows) {
        if (r.status === 'ok') { const s = get(r.skuTeorico, r.description); s.teorico++; s.contado++; s.ok++; }
        else if (r.status === 'faltante') { const s = get(r.skuTeorico, r.description); s.teorico++; s.faltantes++; }
        else if (r.status === 'sobrante') { const s = get(r.skuContado, r.description); s.contado++; s.sobrantes++; }
        else {
            const a = get(r.skuTeorico, null); a.teorico++; a.faltantes++;
            const b = get(r.skuContado, r.description); b.contado++; b.sobrantes++;
        }
    }
    const out = [...m.values()];
    for (const s of out) s.diferencia = s.contado - s.teorico;
    return out.sort((a, b) => Math.abs(b.diferencia) - Math.abs(a.diferencia) || a.sku.localeCompare(b.sku));
}

/** Líneas de ajuste para el ERP: BAJA (-1) por faltante, ALTA (+1) por sobrante; SKU distinto = BAJA + ALTA. */
export function adjustments(rows: DiffRow[]) {
    const out: { sku: string; serial: string; tipo: 'ALTA' | 'BAJA'; cantidad: number; motivo: string }[] = [];
    for (const r of rows) {
        if (r.status === 'faltante') out.push({ sku: r.skuTeorico!, serial: r.serial, tipo: 'BAJA', cantidad: -1, motivo: 'Faltante en conteo' });
        else if (r.status === 'sobrante') out.push({ sku: r.skuContado || '(sin maestro)', serial: r.serial, tipo: 'ALTA', cantidad: 1, motivo: 'Sobrante en conteo' });
        else if (r.status === 'sku_distinto') {
            out.push({ sku: r.skuTeorico!, serial: r.serial, tipo: 'BAJA', cantidad: -1, motivo: `SKU distinto (contado ${r.skuContado})` });
            out.push({ sku: r.skuContado!, serial: r.serial, tipo: 'ALTA', cantidad: 1, motivo: `SKU distinto (teórico ${r.skuTeorico})` });
        }
    }
    return out;
}

// El cruce se arma en memoria; se guarda unos segundos para que paginar y filtrar sea instantáneo.
const diffCache = new Map<string, { at: number; rows: DiffRow[] }>();
const DIFF_TTL = 20_000;

async function loadDiff(company: string): Promise<DiffRow[]> {
    const hit = diffCache.get(company);
    if (hit && Date.now() - hit.at < DIFF_TTL) return hit.rows;
    const pool = getPool();
    const [theo]: any = await pool.query(
        `SELECT st.serial, st.sku, p.description FROM stock_teorico st
         LEFT JOIN products p ON p.code = st.serial WHERE st.company = ?`, [company]);
    const [found]: any = await pool.query(
        `SELECT ss.serial, MAX(p.sku) AS sku, MAX(p.description) AS description,
                GROUP_CONCAT(DISTINCT ss.countNumber ORDER BY ss.countNumber) AS counts,
                GROUP_CONCAT(DISTINCT z.name ORDER BY z.name SEPARATOR ', ') AS zones
         FROM scans_series ss
         JOIN users u ON u.id = ss.userId
         LEFT JOIN zones z ON z.id = ss.zoneId
         LEFT JOIN products p ON p.code = ss.serial
         WHERE u.company = ?
         GROUP BY ss.serial`, [company]);
    const rows = buildDiff(theo, found.map((f: any) => ({ ...f, counts: f.counts == null ? null : String(f.counts) })));
    diffCache.set(company, { at: Date.now(), rows });
    return rows;
}

// --- Avance del conteo ------------------------------------------------------------------------

export type ZoneStatus = 'sin_contar' | 'falta_c1' | 'falta_c2' | 'ok' | 'requiere_c3' | 'cerrada_c3';

/** Estado de una zona según sus lecturas por código y conteo: C1 y C2 tienen que coincidir código por código. */
export function zoneStatus(byCount: Map<number, Map<string, number>>): { status: ZoneStatus; differences: number } {
    const c1 = byCount.get(1), c2 = byCount.get(2), c3 = byCount.get(3);
    if (c3 && c3.size) return { status: 'cerrada_c3', differences: 0 };
    if (!c1?.size && !c2?.size) return { status: 'sin_contar', differences: 0 };
    if (!c1?.size) return { status: 'falta_c1', differences: 0 };
    if (!c2?.size) return { status: 'falta_c2', differences: 0 };
    let differences = 0;
    for (const code of new Set([...c1.keys(), ...c2.keys()])) {
        if (Math.abs((c1.get(code) ?? 0) - (c2.get(code) ?? 0)) > 1e-9) differences++;
    }
    return { status: differences ? 'requiere_c3' : 'ok', differences };
}

export function registerInventoryRoutes(app: express.Express) {
    // ================= Archivo y cierre del inventario =================

    // Copia todas las lecturas de la empresa (con nombres de zona, usuario y SKU tal como están hoy)
    // y el stock teórico a un archivo, y después las borra para empezar un inventario nuevo.
    app.post('/api/inventory/archive', async (req, res) => {
        const { userId, company, name } = req.body || {};
        const nm = asStr(name).trim();
        if (!company || !userId || nm.length < 3) return res.status(400).json({ message: 'company, userId y name (3+ caracteres) son requeridos.' });
        const conn = await getPool().getConnection();
        try {
            const [[u]]: any = await conn.query('SELECT name FROM users WHERE id = ?', [userId]);
            const id = uuidv4();
            await conn.beginTransaction();
            await conn.query('INSERT INTO inventory_archives (id, company, name, archived_by, archived_by_id) VALUES (?, ?, ?, ?, ?)',
                [id, company, nm.slice(0, 255), u?.name ?? asStr(userId), asStr(userId)]);
            const [e]: any = await conn.query(
                `INSERT INTO inventory_archive_ean (archive_id, ean, sku, description, quantity, kind, lote, zone_name, count_number, user_name, synced_at)
                 SELECT ?, se.ean, p.sku, p.description, se.quantity, se.kind, se.lote, z.name, se.countNumber, us.name, se.syncDate
                 FROM scans_ean se JOIN users us ON us.id = se.userId
                 LEFT JOIN zones z ON z.id = se.zoneId LEFT JOIN products p ON p.code = se.ean
                 WHERE us.company = ?`, [id, company]);
            const [s]: any = await conn.query(
                `INSERT INTO inventory_archive_series (archive_id, serial, sku, description, in_master, lote, zone_name, count_number, user_name, scanned_at)
                 SELECT ?, ss.serial, p.sku, p.description, p.code IS NOT NULL, ss.lote, z.name, ss.countNumber, us.name, ss.scannedAt
                 FROM scans_series ss JOIN users us ON us.id = ss.userId
                 LEFT JOIN zones z ON z.id = ss.zoneId LEFT JOIN products p ON p.code = ss.serial
                 WHERE us.company = ?`, [id, company]);
            const [t]: any = await conn.query(
                'INSERT INTO inventory_archive_stock (archive_id, serial, sku) SELECT ?, serial, sku FROM stock_teorico WHERE company = ?', [id, company]);
            await conn.query('UPDATE inventory_archives SET ean_rows = ?, series_rows = ?, stock_rows = ? WHERE id = ?',
                [e.affectedRows, s.affectedRows, t.affectedRows, id]);
            await conn.query('DELETE se FROM scans_ean se JOIN users us ON us.id = se.userId WHERE us.company = ?', [company]);
            await conn.query('DELETE ss FROM scans_series ss JOIN users us ON us.id = ss.userId WHERE us.company = ?', [company]);
            await conn.query('DELETE FROM stock_teorico WHERE company = ?', [company]);
            // Las colectoras ven un inventario nuevo y limpian sus lecturas viejas.
            await conn.query(
                `INSERT INTO inventory_current (company, seq, started_at) VALUES (?, 1, NOW(3))
                 ON DUPLICATE KEY UPDATE seq = seq + 1, started_at = NOW(3)`, [company]);
            await conn.commit();
            diffCache.delete(company);
            res.status(201).json({ message: `Inventario "${nm}" archivado: ${e.affectedRows} lecturas EAN, ${s.affectedRows} series y ${t.affectedRows} filas de stock teórico. Se puede empezar el próximo.`, id });
        } catch (err: any) {
            await conn.rollback().catch(() => {});
            console.error('Error en /api/inventory/archive:', err);
            res.status(500).json({ message: `Error al archivar el inventario: ${err.message}` });
        } finally { conn.release(); }
    });

    app.get('/api/inventory/archives', async (req, res) => {
        const company = asStr(req.query.company);
        if (!company) return res.status(400).json({ message: 'company es requerido.' });
        try {
            const [rows]: any = await getPool().query(
                `SELECT id, name, archived_at AS archivedAt, archived_by AS archivedBy, ean_rows AS eanRows, series_rows AS seriesRows, stock_rows AS stockRows
                 FROM inventory_archives WHERE company = ? ORDER BY archived_at DESC`, [company]);
            res.json(rows);
        } catch (e: any) { res.status(500).json({ message: `Error al listar inventarios archivados: ${e.message}` }); }
    });

    app.get('/api/inventory/archives/:id', async (req, res) => {
        const company = asStr(req.query.company);
        try {
            const pool = getPool();
            const [[inv]]: any = await pool.query(
                'SELECT id, name, archived_at AS archivedAt, archived_by AS archivedBy FROM inventory_archives WHERE id = ? AND company = ?', [req.params.id, company]);
            if (!inv) return res.status(404).json({ message: 'Inventario archivado no encontrado.' });
            const [eanScans]: any = await pool.query(
                `SELECT ean, sku, description, quantity, kind, lote, zone_name AS zoneName, count_number AS countNumber, user_name AS userName, synced_at AS syncDate
                 FROM inventory_archive_ean WHERE archive_id = ? ORDER BY zone_name, count_number, ean`, [inv.id]);
            const [seriesScans]: any = await pool.query(
                `SELECT serial, sku, description, in_master AS inMaster, lote, zone_name AS zoneName, count_number AS countNumber, user_name AS userName, scanned_at AS scannedAt
                 FROM inventory_archive_series WHERE archive_id = ? ORDER BY zone_name, count_number, serial`, [inv.id]);
            const [stock]: any = await pool.query('SELECT serial, sku FROM inventory_archive_stock WHERE archive_id = ? ORDER BY sku, serial', [inv.id]);
            res.json({ inventory: inv, eanScans, seriesScans, stock });
        } catch (e: any) { res.status(500).json({ message: `Error al leer el inventario archivado: ${e.message}` }); }
    });

    app.delete('/api/inventory/archives/:id', async (req, res) => {
        const company = asStr(req.query.company);
        const conn = await getPool().getConnection();
        try {
            await conn.beginTransaction();
            const [r]: any = await conn.query('DELETE FROM inventory_archives WHERE id = ? AND company = ?', [req.params.id, company]);
            if (!r.affectedRows) { await conn.rollback(); return res.status(404).json({ message: 'Inventario archivado no encontrado.' }); }
            for (const t of ['inventory_archive_ean', 'inventory_archive_series', 'inventory_archive_stock']) {
                await conn.query(`DELETE FROM ${t} WHERE archive_id = ?`, [req.params.id]);
            }
            await conn.commit();
            res.json({ message: 'Inventario archivado eliminado.' });
        } catch (e: any) {
            await conn.rollback().catch(() => {});
            res.status(500).json({ message: `Error al eliminar el archivo: ${e.message}` });
        } finally { conn.release(); }
    });

    // Inventario en curso (las colectoras lo consultan para saber si hubo un cierre).
    app.get('/api/inventory/current', async (req, res) => {
        const company = asStr(req.query.company);
        try {
            const [[r]]: any = await getPool().query(
                // En milisegundos desde 1970: no depende de la zona horaria del servidor MySQL.
                'SELECT seq, ROUND(UNIX_TIMESTAMP(started_at) * 1000) AS startedMs FROM inventory_current WHERE company = ?', [company]);
            res.json({ seq: Number(r?.seq ?? 0), startedAt: r?.startedMs ? new Date(Number(r.startedMs)).toISOString() : null });
        } catch (e: any) { res.status(500).json({ message: e.message }); }
    });

    // ================= Series fuera del maestro =================

    // Series leídas que no están en el maestro (la colectora deja registrarlas igual). Si la serie está
    // en el stock teórico, se sugiere su SKU.
    app.get('/api/inventory/unknown-series', async (req, res) => {
        const company = asStr(req.query.company);
        if (!company) return res.status(400).json({ message: 'company es requerido.' });
        try {
            const [rows]: any = await getPool().query(
                `SELECT ss.serial, COUNT(*) AS n_reads,
                        GROUP_CONCAT(DISTINCT ss.countNumber ORDER BY ss.countNumber) AS counts,
                        GROUP_CONCAT(DISTINCT z.name ORDER BY z.name SEPARATOR ', ') AS zones,
                        GROUP_CONCAT(DISTINCT u.name ORDER BY u.name SEPARATOR ', ') AS users,
                        MIN(ss.scannedAt) AS firstAt,
                        MAX(st.sku) AS suggestedSku
                 FROM scans_series ss
                 JOIN users u ON u.id = ss.userId
                 LEFT JOIN products p ON p.code = ss.serial
                 LEFT JOIN zones z ON z.id = ss.zoneId
                 LEFT JOIN stock_teorico st ON st.company = u.company AND st.serial = ss.serial
                 WHERE u.company = ? AND p.code IS NULL
                 GROUP BY ss.serial
                 ORDER BY firstAt DESC
                 LIMIT 5000`, [company]);
            // Descripción sugerida: la de otro artículo del mismo SKU.
            const skus = [...new Set(rows.map((r: any) => r.suggestedSku).filter(Boolean))];
            const desc = new Map<string, string>();
            if (skus.length) {
                const [d]: any = await getPool().query('SELECT sku, MAX(description) AS description FROM products WHERE sku IN (?) GROUP BY sku', [skus]);
                for (const r of d) desc.set(r.sku, r.description ?? '');
            }
            res.json(rows.map((r: any) => ({
                ...r, reads: Number(r.n_reads), n_reads: undefined, counts: r.counts == null ? '' : String(r.counts),
                suggestedDescription: r.suggestedSku ? desc.get(r.suggestedSku) ?? null : null,
            })));
        } catch (e: any) { res.status(500).json({ message: `Error al listar series fuera del maestro: ${e.message}` }); }
    });

    app.get('/api/inventory/unknown-series/count', async (req, res) => {
        const company = asStr(req.query.company);
        try {
            const [[r]]: any = await getPool().query(
                `SELECT COUNT(DISTINCT ss.serial) AS n FROM scans_series ss JOIN users u ON u.id = ss.userId
                 LEFT JOIN products p ON p.code = ss.serial WHERE u.company = ? AND p.code IS NULL`, [company]);
            res.json({ count: Number(r?.n ?? 0) });
        } catch (e: any) { res.status(500).json({ message: e.message }); }
    });

    // Da de alta en el maestro (tipo serie) las series indicadas. Desde ese momento sus lecturas
    // aparecen en todos los informes y las colectoras las reciben con el próximo delta del maestro.
    app.post('/api/inventory/unknown-series/resolve', async (req, res) => {
        const items = Array.isArray(req.body?.items) ? req.body.items : null;
        if (!items?.length) return res.status(400).json({ message: 'items es requerido.' });
        if (items.length > 5000) return res.status(413).json({ message: 'Máximo 5000 series por vez.' });
        try {
            const pool = getPool();
            const clean = items.map((i: any) => ({ code: normalizeSerial(i.serial), sku: asStr(i.sku).trim(), description: asStr(i.description).trim() }))
                .filter((i: any) => i.code && i.sku);
            if (!clean.length) return res.status(400).json({ message: 'Cada serie necesita un SKU.' });
            // Descripción vacía: se copia la de otro artículo del mismo SKU.
            const needDesc = [...new Set(clean.filter((c: any) => !c.description).map((c: any) => c.sku))];
            const descBySku = new Map<string, string>();
            if (needDesc.length) {
                const [d]: any = await pool.query('SELECT sku, MAX(description) AS description FROM products WHERE sku IN (?) GROUP BY sku', [needDesc]);
                for (const r of d) descBySku.set(r.sku, r.description ?? '');
            }
            const values = clean.map((c: any) => [c.code, c.sku, (c.description || descBySku.get(c.sku) || '').slice(0, 255), 'serie']);
            const [r]: any = await pool.query('INSERT IGNORE INTO products (code, sku, description, type) VALUES ?', [values]);
            diffCache.clear();
            res.status(201).json({ message: `${r.affectedRows} series dadas de alta en el maestro.`, count: r.affectedRows, skipped: items.length - r.affectedRows });
        } catch (e: any) { res.status(500).json({ message: `Error al dar de alta: ${e.message}` }); }
    });

    // ================= Stock teórico =================

    // Recibe filas { serial, sku } en tandas. replace=true (en la primera tanda) borra el stock anterior de la empresa.
    app.post('/api/stock/import', async (req, res) => {
        const { company, userId, replace } = req.body || {};
        const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
        if (!company || !rows) return res.status(400).json({ message: 'company y rows son requeridos.' });
        if (rows.length > 20000) return res.status(413).json({ message: 'Máximo 20000 filas por tanda.' });
        const seen = new Map<string, string>();
        let invalid = 0;
        for (const r of rows) {
            const serial = normalizeSerial(r?.serial), sku = asStr(r?.sku).trim();
            if (!serial || !sku || serial.length > 255 || sku.length > 100) { invalid++; continue; }
            seen.set(serial, sku);
        }
        const conn = await getPool().getConnection();
        try {
            await conn.beginTransaction();
            if (replace) await conn.query('DELETE FROM stock_teorico WHERE company = ?', [company]);
            if (seen.size) {
                const values = [...seen].map(([serial, sku]) => [company, serial, sku, asStr(userId) || null]);
                await conn.query(
                    `INSERT INTO stock_teorico (company, serial, sku, imported_by) VALUES ?
                     ON DUPLICATE KEY UPDATE sku = VALUES(sku), imported_by = VALUES(imported_by), imported_at = CURRENT_TIMESTAMP`, [values]);
            }
            await conn.commit();
            diffCache.delete(company);
            res.status(201).json({ imported: seen.size, invalid, duplicated: rows.length - invalid - seen.size });
        } catch (e: any) {
            await conn.rollback().catch(() => {});
            res.status(500).json({ message: `Error al importar el stock teórico: ${e.message}` });
        } finally { conn.release(); }
    });

    app.delete('/api/stock', async (req, res) => {
        const company = asStr(req.query.company);
        if (!company) return res.status(400).json({ message: 'company es requerido.' });
        try {
            const [r]: any = await getPool().query('DELETE FROM stock_teorico WHERE company = ?', [company]);
            diffCache.delete(company);
            res.json({ message: `${r.affectedRows} filas de stock teórico eliminadas.` });
        } catch (e: any) { res.status(500).json({ message: e.message }); }
    });

    app.get('/api/stock/summary', async (req, res) => {
        const company = asStr(req.query.company);
        if (!company) return res.status(400).json({ message: 'company es requerido.' });
        try {
            const [[s]]: any = await getPool().query(
                'SELECT COUNT(*) AS total, COUNT(DISTINCT sku) AS skus, MAX(imported_at) AS importedAt FROM stock_teorico WHERE company = ?', [company]);
            const rows = Number(s.total) ? await loadDiff(company) : [];
            const by = { ok: 0, faltante: 0, sobrante: 0, sku_distinto: 0 } as Record<DiffStatus, number>;
            for (const r of rows) by[r.status]++;
            res.json({ total: Number(s.total), skus: Number(s.skus), importedAt: s.importedAt, ...by });
        } catch (e: any) { res.status(500).json({ message: `Error al leer el stock teórico: ${e.message}` }); }
    });

    // Diferencias por serie. status: ok | faltante | sobrante | sku_distinto | diferencias (todo menos ok). pageSize=0 => todo.
    app.get('/api/stock/diff', async (req, res) => {
        const company = asStr(req.query.company);
        if (!company) return res.status(400).json({ message: 'company es requerido.' });
        try {
            let rows = await loadDiff(company);
            const status = asStr(req.query.status), search = asStr(req.query.search).trim().toLowerCase();
            if (status === 'diferencias') rows = rows.filter(r => r.status !== 'ok');
            else if (status) rows = rows.filter(r => r.status === status);
            if (search) rows = rows.filter(r => [r.serial, r.skuTeorico, r.skuContado, r.description, r.zones].some(v => v && v.toLowerCase().includes(search)));
            const page = Math.max(1, Math.trunc(Number(req.query.page)) || 1);
            const raw = Math.trunc(Number(req.query.pageSize));
            const pageSize = raw === 0 ? 0 : Math.min(Math.max(raw || 15, 1), 200);
            const sorted = [...rows].sort((a, b) => a.status.localeCompare(b.status) || a.serial.localeCompare(b.serial));
            res.json({ rows: pageSize ? sorted.slice((page - 1) * pageSize, page * pageSize) : sorted, total: rows.length, page, pageSize });
        } catch (e: any) { res.status(500).json({ message: `Error al calcular diferencias: ${e.message}` }); }
    });

    app.get('/api/stock/diff-by-sku', async (req, res) => {
        const company = asStr(req.query.company);
        if (!company) return res.status(400).json({ message: 'company es requerido.' });
        try { res.json(diffBySku(await loadDiff(company))); }
        catch (e: any) { res.status(500).json({ message: `Error al calcular diferencias por SKU: ${e.message}` }); }
    });

    app.get('/api/stock/adjustments', async (req, res) => {
        const company = asStr(req.query.company);
        if (!company) return res.status(400).json({ message: 'company es requerido.' });
        try { res.json(adjustments(await loadDiff(company))); }
        catch (e: any) { res.status(500).json({ message: `Error al armar los ajustes: ${e.message}` }); }
    });

    // ================= Avance del conteo =================

    app.get('/api/reports/progress', async (req, res) => {
        const company = asStr(req.query.company);
        if (!company) return res.status(400).json({ message: 'company es requerido.' });
        try {
            const pool = getPool();
            const [zones]: any = await pool.query('SELECT id, name FROM zones WHERE company = ? ORDER BY name', [company]);
            const [agg]: any = await pool.query(
                `SELECT s.zoneId, s.code, s.countNumber, SUM(s.qty) AS qty
                 FROM (${READS}) s JOIN users u ON u.id = s.userId
                 WHERE u.company = ? GROUP BY s.zoneId, s.code, s.countNumber`, [company]);
            const byZone = new Map<string, Map<number, Map<string, number>>>();
            for (const r of agg) {
                let z = byZone.get(r.zoneId); if (!z) byZone.set(r.zoneId, z = new Map());
                let c = z.get(Number(r.countNumber)); if (!c) z.set(Number(r.countNumber), c = new Map());
                c.set(r.code, Number(r.qty));
            }
            const sum = (m?: Map<string, number>) => m ? [...m.values()].reduce((a, b) => a + b, 0) : 0;
            const known = new Set(zones.map((z: any) => z.id));
            const zoneRows = zones.map((z: any) => {
                const m = byZone.get(z.id) ?? new Map();
                const st = zoneStatus(m);
                return { id: z.id, name: z.name, ...st, c1: sum(m.get(1)), c2: sum(m.get(2)), c3: sum(m.get(3)) };
            });
            // Lecturas en zonas que ya no existen: se informan para que no se pierdan de vista.
            const orphanZones = [...byZone.keys()].filter(id => !known.has(id)).length;
            const totals: Record<ZoneStatus, number> = { sin_contar: 0, falta_c1: 0, falta_c2: 0, ok: 0, requiere_c3: 0, cerrada_c3: 0 };
            for (const z of zoneRows) totals[z.status as ZoneStatus]++;

            const [byUser]: any = await pool.query(
                `SELECT u.name AS userName, s.countNumber, COUNT(*) AS n_reads, SUM(s.qty) AS units, MAX(s.ts) AS lastAt,
                        COUNT(DISTINCT s.zoneId) AS zones
                 FROM (${READS}) s JOIN users u ON u.id = s.userId
                 WHERE u.company = ? GROUP BY u.name, s.countNumber ORDER BY u.name, s.countNumber`, [company]);
            const [byHour]: any = await pool.query(
                `SELECT DATE_FORMAT(s.ts, '%Y-%m-%d %H:00') AS hour, COUNT(*) AS n_reads, SUM(s.qty) AS units
                 FROM (${READS}) s JOIN users u ON u.id = s.userId
                 WHERE u.company = ? AND s.ts >= NOW() - INTERVAL 24 HOUR GROUP BY hour ORDER BY hour`, [company]);
            const [[unk]]: any = await pool.query(
                `SELECT COUNT(DISTINCT ss.serial) AS n FROM scans_series ss JOIN users u ON u.id = ss.userId
                 LEFT JOIN products p ON p.code = ss.serial WHERE u.company = ? AND p.code IS NULL`, [company]);
            const counted = zoneRows.length - totals.sin_contar;
            res.json({
                zones: zoneRows, totals, totalZones: zoneRows.length, countedZones: counted,
                closedZones: totals.ok + totals.cerrada_c3, orphanZones, unknownSeries: Number(unk?.n ?? 0),
                byUser: byUser.map(({ n_reads, ...r }: any) => ({ ...r, reads: Number(n_reads), units: Number(r.units), zones: Number(r.zones) })),
                byHour: byHour.map(({ n_reads, ...r }: any) => ({ ...r, reads: Number(n_reads), units: Number(r.units) })),
            });
        } catch (e: any) {
            console.error('Error en /api/reports/progress:', e);
            res.status(500).json({ message: `Error al calcular el avance: ${e.message}` });
        }
    });
}
