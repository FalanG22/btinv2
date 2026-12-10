// Almacenamiento en SQLite nativo (plugin @capacitor-community/sqlite).
// Maestro: products(code PK) WITHOUT ROWID -> búsqueda por clave en < 1 ms con 500k filas.
import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import type { Product, Scan, ScanKind, ScanStatus, Store } from './types';

const DB_NAME = 'btscinv';
const sqlite = new SQLiteConnection(CapacitorSQLite);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  code TEXT PRIMARY KEY NOT NULL, sku TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', type TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS scans (
  id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL, zone_id TEXT NOT NULL, count INTEGER NOT NULL,
  session_id TEXT NOT NULL, code TEXT NOT NULL, quantity REAL NOT NULL, lote TEXT,
  scanned_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_scans_status ON scans(status, scanned_at);
CREATE INDEX IF NOT EXISTS idx_scans_lookup ON scans(kind, zone_id, count, code);
`;

const toScan = (r: any): Scan => ({
  id: r.id, kind: r.kind, zoneId: r.zone_id, count: r.count, sessionId: r.session_id, code: r.code,
  quantity: r.quantity, lote: r.lote ?? null, scannedAt: r.scanned_at, status: r.status, reason: r.reason ?? null,
});

export class SqliteStore implements Store {
  private constructor(private db: SQLiteDBConnection) {}

  static async open(): Promise<SqliteStore> {
    const consistent = (await sqlite.checkConnectionsConsistency()).result;
    const exists = (await sqlite.isConnection(DB_NAME, false)).result;
    const db = consistent && exists
      ? await sqlite.retrieveConnection(DB_NAME, false)
      : await sqlite.createConnection(DB_NAME, false, 'no-encryption', 1, false);
    await db.open();
    // PRAGMA journal_mode devuelve una fila: en Android nuevos execute() (execSQL) lo rechaza con
    // "Queries can be performed using SQLiteDatabase query or rawQuery methods only". Va por query()
    // y, si igual falla, se sigue sin WAL (es solo rendimiento).
    try { await db.query('PRAGMA journal_mode=WAL;'); } catch { /* sin WAL */ }
    try { await db.query('PRAGMA synchronous=NORMAL;'); } catch { /* por defecto */ }
    await db.execute(SCHEMA);
    return new SqliteStore(db);
  }

  async getProduct(code: string) {
    const r = await this.db.query('SELECT code, sku, description, type FROM products WHERE code = ?', [code]);
    return (r.values?.[0] as Product | undefined) ?? undefined;
  }
  async upsertProducts(items: Product[]) {
    if (!items.length) return;
    // INSERT de varias filas por sentencia (SQLite admite hasta 999 variables: 4 por fila -> 200 filas).
    // Mucho más rápido que una sentencia por producto: el plugin cruza el puente nativo una vez por sentencia.
    const ROWS = 200;
    const set: { statement: string; values: any[] }[] = [];
    for (let i = 0; i < items.length; i += ROWS) {
      const part = items.slice(i, i + ROWS);
      set.push({
        statement: 'INSERT OR REPLACE INTO products (code, sku, description, type) VALUES ' + part.map(() => '(?, ?, ?, ?)').join(', '),
        values: part.flatMap(p => [p.code, p.sku, p.description ?? '', p.type]),
      });
    }
    // Transacciones de ~2000 filas con una pausa entre cada una: la pantalla sigue respondiendo mientras guarda.
    for (let i = 0; i < set.length; i += 10) {
      await this.db.executeSet(set.slice(i, i + 10), true);
      await new Promise(r => setTimeout(r, 0));
    }
  }
  async deleteProducts(codes: string[]) {
    if (!codes.length) return;
    await this.db.executeSet(codes.map(c => ({ statement: 'DELETE FROM products WHERE code = ?', values: [c] })), true);
  }
  async clearProducts() { await this.db.run('DELETE FROM products', [], false); }
  async countProducts() {
    const r = await this.db.query('SELECT COUNT(*) AS n FROM products');
    return Number(r.values?.[0]?.n ?? 0);
  }
  async getMeta(key: string) {
    const r = await this.db.query('SELECT v FROM meta WHERE k = ?', [key]);
    return (r.values?.[0]?.v as string | undefined) ?? null;
  }
  async setMeta(key: string, value: string) {
    await this.db.run('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', [key, value], false);
  }
  async addScan(s: Scan) {
    await this.db.run(
      `INSERT OR IGNORE INTO scans (id, kind, zone_id, count, session_id, code, quantity, lote, scanned_at, status, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [s.id, s.kind, s.zoneId, s.count, s.sessionId, s.code, s.quantity, s.lote, s.scannedAt, s.status, s.reason], false);
  }
  async hasScan(kind: ScanKind, zoneId: string, count: number, code: string) {
    const r = await this.db.query(
      "SELECT 1 AS x FROM scans WHERE kind = ? AND zone_id = ? AND count = ? AND code = ? AND status <> 'rejected' LIMIT 1",
      [kind, zoneId, count, code]);
    return (r.values?.length ?? 0) > 0;
  }
  async pendingScans(limit: number) {
    const r = await this.db.query("SELECT * FROM scans WHERE status = 'pending' ORDER BY scanned_at LIMIT ?", [limit]);
    return (r.values ?? []).map(toScan);
  }
  async setScanStatus(updates: { id: string; status: ScanStatus; reason: string | null }[]) {
    if (!updates.length) return;
    await this.db.executeSet(updates.map(u => ({ statement: 'UPDATE scans SET status = ?, reason = ? WHERE id = ?', values: [u.status, u.reason, u.id] })), true);
  }
  async countScans(status: ScanStatus) {
    const r = await this.db.query('SELECT COUNT(*) AS n FROM scans WHERE status = ?', [status]);
    return Number(r.values?.[0]?.n ?? 0);
  }
  async getScan(id: string) {
    const r = await this.db.query('SELECT * FROM scans WHERE id = ?', [id]);
    return r.values?.[0] ? toScan(r.values[0]) : undefined;
  }
  async deleteScan(id: string) { await this.db.run('DELETE FROM scans WHERE id = ?', [id], false); }
  async updateScanQuantity(id: string, quantity: number) { await this.db.run('UPDATE scans SET quantity = ? WHERE id = ?', [quantity, id], false); }
  async clearScans(statuses: ScanStatus[]) {
    if (!statuses.length) return;
    await this.db.run(`DELETE FROM scans WHERE status IN (${statuses.map(() => '?').join(',')})`, statuses, false);
  }
  async deleteMetaPrefix(prefix: string) {
    await this.db.run("DELETE FROM meta WHERE substr(k, 1, ?) = ?", [prefix.length, prefix], false);
  }
  async listScans(p: { zoneId: string; count: number; kind: ScanKind; limit: number }) {
    const r = await this.db.query(
      'SELECT * FROM scans WHERE zone_id = ? AND count = ? AND kind = ? ORDER BY scanned_at DESC LIMIT ?',
      [p.zoneId, p.count, p.kind, p.limit]);
    return (r.values ?? []).map(toScan);
  }
}
