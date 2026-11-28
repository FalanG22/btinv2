// Migración de MySQL para la APK de colectoras. Es idempotente (cada paso se omite si ya está hecho)
// y por defecto SOLO MUESTRA lo que haría. Para aplicarla: --apply
//
//   npx ts-node --transpile-only scripts/migrate-mobile.ts            (simulacro)
//   npx ts-node --transpile-only scripts/migrate-mobile.ts --apply    (aplica)
//
// Conviene correrla fuera del horario de uso: los ALTER sobre `products` (~508k filas) bloquean
// escrituras unos minutos. Hacer un backup antes. MySQL 5.7: no hay ADD COLUMN IF NOT EXISTS,
// por eso cada paso consulta information_schema primero.
import dotenv from 'dotenv';
dotenv.config();
import { getPool } from '../src/database';

const APPLY = process.argv.includes('--apply');
const DB = process.env.DB_DATABASE;

type Step = { name: string; done: () => Promise<boolean>; sql: string[] };
const q = async (sql: string, p: any[] = []) => (await getPool().query(sql, p))[0] as any[];

const hasColumn = async (t: string, c: string) =>
    (await q('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME=?', [DB, t, c])).length > 0;
const columnType = async (t: string, c: string) =>
    (await q('SELECT COLUMN_TYPE ct FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME=?', [DB, t, c]))[0]?.ct as string | undefined;
const hasIndex = async (t: string, i: string) =>
    (await q('SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND INDEX_NAME=?', [DB, t, i])).length > 0;
const hasTable = async (t: string) =>
    (await q('SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME=?', [DB, t])).length > 0;
const hasTrigger = async (t: string) =>
    (await q('SELECT 1 FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=? AND TRIGGER_NAME=?', [DB, t])).length > 0;

const steps: Step[] = [
    {
        name: 'products.updated_at (marca de cambio para el delta del maestro)',
        done: () => hasColumn('products', 'updated_at'),
        sql: ['ALTER TABLE products ADD COLUMN updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)'],
    },
    {
        name: 'índice products(updated_at, code)',
        done: () => hasIndex('products', 'idx_products_updated'),
        sql: ['ALTER TABLE products ADD INDEX idx_products_updated (updated_at, code)'],
    },
    {
        name: 'tabla products_deleted + trigger de bajas',
        done: async () => (await hasTable('products_deleted')) && (await hasTrigger('products_after_delete')),
        sql: [
            `CREATE TABLE IF NOT EXISTS products_deleted (
               seq BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
               code VARCHAR(255) NOT NULL,
               deleted_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
               KEY idx_deleted_seq (seq)
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
            'DROP TRIGGER IF EXISTS products_after_delete',
            `CREATE TRIGGER products_after_delete AFTER DELETE ON products
               FOR EACH ROW INSERT INTO products_deleted (code) VALUES (OLD.code)`,
        ],
    },
    {
        name: 'tabla master_meta (generación del maestro: sube cuando se borra por tipo)',
        done: () => hasTable('master_meta'),
        sql: [
            `CREATE TABLE IF NOT EXISTS master_meta (
               id TINYINT NOT NULL PRIMARY KEY,
               generation INT NOT NULL DEFAULT 1,
               updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
             ) ENGINE=InnoDB`,
            'INSERT IGNORE INTO master_meta (id, generation) VALUES (1, 1)',
        ],
    },
    {
        name: 'scans_series.client_id (idempotencia) + índice único',
        done: async () => (await hasColumn('scans_series', 'client_id')) && (await hasIndex('scans_series', 'uq_series_client')),
        sql: [
            'ALTER TABLE scans_series ADD COLUMN client_id VARCHAR(36) NULL',
            'ALTER TABLE scans_series ADD UNIQUE KEY uq_series_client (client_id)',
        ],
    },
    {
        name: 'scans_series.lote',
        done: () => hasColumn('scans_series', 'lote'),
        sql: ['ALTER TABLE scans_series ADD COLUMN lote VARCHAR(50) NULL'],
    },
    {
        name: 'scans_ean.client_id (idempotencia) + índice único',
        done: async () => (await hasColumn('scans_ean', 'client_id')) && (await hasIndex('scans_ean', 'uq_ean_client')),
        sql: [
            'ALTER TABLE scans_ean ADD COLUMN client_id VARCHAR(36) NULL',
            'ALTER TABLE scans_ean ADD UNIQUE KEY uq_ean_client (client_id)',
        ],
    },
    {
        name: 'scans_ean.lote',
        done: () => hasColumn('scans_ean', 'lote'),
        sql: ['ALTER TABLE scans_ean ADD COLUMN lote VARCHAR(50) NULL'],
    },
    {
        name: "scans_ean.kind ('ean' | 'mp')",
        done: () => hasColumn('scans_ean', 'kind'),
        sql: ["ALTER TABLE scans_ean ADD COLUMN kind VARCHAR(5) NOT NULL DEFAULT 'ean'"],
    },
    {
        name: 'scans_ean.quantity FLOAT(10,2) -> DECIMAL(12,3) (kg exactos)',
        done: async () => ((await columnType('scans_ean', 'quantity')) || '').startsWith('decimal'),
        sql: ['ALTER TABLE scans_ean MODIFY COLUMN quantity DECIMAL(12,3) NOT NULL'],
    },
    {
        name: 'tabla devices (equipos registrados y revocación)',
        done: () => hasTable('devices'),
        sql: [
            `CREATE TABLE IF NOT EXISTS devices (
               id VARCHAR(36) NOT NULL PRIMARY KEY,
               name VARCHAR(100) NOT NULL,
               user_id VARCHAR(255) NOT NULL,
               app_version VARCHAR(20) NULL,
               master_generation INT NULL,
               master_cursor VARCHAR(80) NULL,
               pending_scans INT NULL,
               revoked TINYINT(1) NOT NULL DEFAULT 0,
               created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
               last_seen TIMESTAMP NULL
             ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        ],
    },
];

(async () => {
    console.log(`[migrate-mobile] Base: ${DB} — modo ${APPLY ? 'APLICAR' : 'SIMULACRO (usar --apply para aplicar)'}`);
    for (const s of steps) {
        if (await s.done()) { console.log(`  ya hecho   · ${s.name}`); continue; }
        console.log(`  pendiente  · ${s.name}`);
        for (const stmt of s.sql) {
            console.log(`      ${stmt.replace(/\s+/g, ' ').trim()}`);
            if (APPLY) await getPool().query(stmt);
        }
    }
    console.log(APPLY ? '[migrate-mobile] Listo.' : '[migrate-mobile] Simulacro terminado: no se cambió nada.');
    await getPool().end();
})().catch(e => { console.error('[migrate-mobile] Error:', e.message); process.exit(1); });
