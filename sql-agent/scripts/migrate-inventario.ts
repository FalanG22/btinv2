// Migración de MySQL para la gestión del inventario: archivo y cierre, stock teórico e índices de
// los informes. Es idempotente y por defecto SOLO MUESTRA lo que haría. Para aplicarla: --apply
//
//   npx ts-node --transpile-only scripts/migrate-inventario.ts            (simulacro)
//   npx ts-node --transpile-only scripts/migrate-inventario.ts --apply    (aplica)
//
// Requiere haber corrido antes migrate-mobile.ts (usa scans_*.lote y scans_ean.kind).
// Los índices nuevos sobre scans_ean / scans_series tardan según el volumen: correrla fuera del
// horario de conteo y con backup.
import dotenv from 'dotenv';
dotenv.config();
import { getPool } from '../src/database';

const APPLY = process.argv.includes('--apply');
const DB = process.env.DB_DATABASE;

type Step = { name: string; done: () => Promise<boolean>; sql: string[] };
const q = async (sql: string, p: any[] = []) => (await getPool().query(sql, p))[0] as any[];

const hasTable = async (t: string) =>
    (await q('SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME=?', [DB, t])).length > 0;
/** ¿Hay algún índice cuyas primeras columnas sean exactamente `cols`, en ese orden? */
const hasIndexOn = async (t: string, cols: string[]) => {
    const rows = await q(
        'SELECT INDEX_NAME i, SEQ_IN_INDEX n, COLUMN_NAME c FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? ORDER BY INDEX_NAME, SEQ_IN_INDEX',
        [DB, t]);
    const byIndex = new Map<string, string[]>();
    for (const r of rows) (byIndex.get(r.i) ?? byIndex.set(r.i, []).get(r.i)!).push(String(r.c).toLowerCase());
    return [...byIndex.values()].some(c => cols.every((col, k) => c[k] === col.toLowerCase()));
};
const index = (t: string, name: string, cols: string[]): Step => ({
    name: `índice ${t}(${cols.join(', ')})`,
    done: () => hasIndexOn(t, cols),
    sql: [`ALTER TABLE ${t} ADD INDEX ${name} (${cols.join(', ')})`],
});

const steps: Step[] = [
    {
        name: 'tabla inventory_archives (cabecera de cada inventario archivado)',
        done: () => hasTable('inventory_archives'),
        sql: [`CREATE TABLE IF NOT EXISTS inventory_archives (
                 id VARCHAR(255) NOT NULL PRIMARY KEY,
                 company VARCHAR(100) NOT NULL,
                 name VARCHAR(255) NOT NULL,
                 archived_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                 archived_by VARCHAR(255) NULL,
                 archived_by_id VARCHAR(255) NULL,
                 ean_rows INT NOT NULL DEFAULT 0,
                 series_rows INT NOT NULL DEFAULT 0,
                 stock_rows INT NOT NULL DEFAULT 0,
                 KEY idx_archives_company (company, archived_at)
               ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
    },
    {
        name: 'tabla inventory_archive_ean',
        done: () => hasTable('inventory_archive_ean'),
        sql: [`CREATE TABLE IF NOT EXISTS inventory_archive_ean (
                 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
                 archive_id VARCHAR(255) NOT NULL,
                 ean VARCHAR(255) NOT NULL,
                 sku VARCHAR(100) NULL,
                 description VARCHAR(255) NULL,
                 quantity DECIMAL(12,3) NOT NULL,
                 kind VARCHAR(5) NULL,
                 lote VARCHAR(50) NULL,
                 zone_name VARCHAR(255) NULL,
                 count_number INT NOT NULL,
                 user_name VARCHAR(255) NULL,
                 synced_at DATETIME NULL,
                 KEY idx_arch_ean (archive_id)
               ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
    },
    {
        name: 'tabla inventory_archive_series',
        done: () => hasTable('inventory_archive_series'),
        sql: [`CREATE TABLE IF NOT EXISTS inventory_archive_series (
                 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
                 archive_id VARCHAR(255) NOT NULL,
                 serial VARCHAR(255) NOT NULL,
                 sku VARCHAR(100) NULL,
                 description VARCHAR(255) NULL,
                 in_master TINYINT(1) NOT NULL DEFAULT 1,
                 lote VARCHAR(50) NULL,
                 zone_name VARCHAR(255) NULL,
                 count_number INT NOT NULL,
                 user_name VARCHAR(255) NULL,
                 scanned_at DATETIME NULL,
                 KEY idx_arch_series (archive_id)
               ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
    },
    {
        name: 'tabla inventory_archive_stock (foto del stock teórico al cerrar)',
        done: () => hasTable('inventory_archive_stock'),
        sql: [`CREATE TABLE IF NOT EXISTS inventory_archive_stock (
                 archive_id VARCHAR(255) NOT NULL,
                 serial VARCHAR(255) NOT NULL,
                 sku VARCHAR(100) NOT NULL,
                 KEY idx_arch_stock (archive_id)
               ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
    },
    {
        name: 'tabla inventory_current (número de inventario en curso por empresa, lo leen las colectoras)',
        done: () => hasTable('inventory_current'),
        sql: [`CREATE TABLE IF NOT EXISTS inventory_current (
                 company VARCHAR(100) NOT NULL PRIMARY KEY,
                 seq INT NOT NULL DEFAULT 0,
                 started_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
               ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
    },
    {
        name: 'tabla stock_teorico (serie + SKU importados del ERP)',
        done: () => hasTable('stock_teorico'),
        sql: [`CREATE TABLE IF NOT EXISTS stock_teorico (
                 company VARCHAR(100) NOT NULL,
                 serial VARCHAR(255) NOT NULL,
                 sku VARCHAR(100) NOT NULL,
                 imported_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                 imported_by VARCHAR(255) NULL,
                 PRIMARY KEY (company, serial),
                 KEY idx_stock_sku (company, sku)
               ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`],
    },
    {
        // Versión anterior del archivo (tablas inventories / archived_scans_*): se copian al formato nuevo,
        // con nombres de zona, usuario y SKU, para que sigan apareciendo en "Gestión de Inventario".
        name: 'copiar inventarios archivados con la versión anterior (tabla inventories)',
        done: async () => {
            if (!(await hasTable('inventories'))) return true;
            if (!(await hasTable('inventory_archives'))) return false;
            const [r] = await q('SELECT COUNT(*) n FROM inventories i WHERE NOT EXISTS (SELECT 1 FROM inventory_archives a WHERE a.id = i.id)');
            return Number(r.n) === 0;
        },
        sql: [
            `INSERT INTO inventory_archive_ean (archive_id, ean, sku, description, quantity, kind, zone_name, count_number, user_name, synced_at)
             SELECT a.inventoryId, a.ean, p.sku, p.description, a.quantity, 'ean', z.name, a.countNumber, u.name, a.syncDate
             FROM archived_scans_ean a
             JOIN inventories i ON i.id = a.inventoryId
             LEFT JOIN products p ON p.code = a.ean LEFT JOIN zones z ON z.id = a.zoneId LEFT JOIN users u ON u.id = a.userId
             WHERE NOT EXISTS (SELECT 1 FROM inventory_archives x WHERE x.id = i.id)`,
            `INSERT INTO inventory_archive_series (archive_id, serial, sku, description, in_master, zone_name, count_number, user_name, scanned_at)
             SELECT a.inventoryId, a.serial, p.sku, p.description, p.code IS NOT NULL, z.name, a.countNumber, u.name, a.scannedAt
             FROM archived_scans_series a
             JOIN inventories i ON i.id = a.inventoryId
             LEFT JOIN products p ON p.code = a.serial LEFT JOIN zones z ON z.id = a.zoneId LEFT JOIN users u ON u.id = a.userId
             WHERE NOT EXISTS (SELECT 1 FROM inventory_archives x WHERE x.id = i.id)`,
            `INSERT INTO inventory_archives (id, company, name, archived_at, archived_by, ean_rows, series_rows)
             SELECT i.id, i.company, i.name, i.archivedAt, i.archivedBy,
                    (SELECT COUNT(*) FROM inventory_archive_ean e WHERE e.archive_id = i.id),
                    (SELECT COUNT(*) FROM inventory_archive_series s WHERE s.archive_id = i.id)
             FROM inventories i WHERE NOT EXISTS (SELECT 1 FROM inventory_archives x WHERE x.id = i.id)`,
        ],
    },
    // Índices para informes, avance y envíos de la colectora (se omiten si ya hay uno equivalente).
    index('scans_series', 'idx_ss_serial_count', ['serial', 'countNumber']),
    index('scans_series', 'idx_ss_zone_count', ['zoneId', 'countNumber']),
    index('scans_series', 'idx_ss_user', ['userId']),
    index('scans_ean', 'idx_se_zone_count', ['zoneId', 'countNumber']),
    index('scans_ean', 'idx_se_ean', ['ean']),
    index('scans_ean', 'idx_se_user', ['userId']),
    index('scans_ean', 'idx_se_session', ['sessionId']),
    index('users', 'idx_users_company', ['company']),
    index('zones', 'idx_zones_company', ['company']),
    index('products', 'idx_products_sku', ['sku']),
];

(async () => {
    console.log(`[migrate-inventario] Base: ${DB} — modo ${APPLY ? 'APLICAR' : 'SIMULACRO (usar --apply para aplicar)'}`);
    for (const s of steps) {
        if (await s.done()) { console.log(`  ya hecho   · ${s.name}`); continue; }
        console.log(`  pendiente  · ${s.name}`);
        for (const stmt of s.sql) {
            console.log(`      ${stmt.replace(/\s+/g, ' ').trim()}`);
            if (APPLY) await getPool().query(stmt);
        }
    }
    console.log(APPLY ? '[migrate-inventario] Listo.' : '[migrate-inventario] Simulacro terminado: no se cambió nada.');
    await getPool().end();
})().catch(e => { console.error('[migrate-inventario] Error:', e.message); process.exit(1); });
