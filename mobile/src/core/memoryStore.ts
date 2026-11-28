import type { Product, Scan, ScanKind, ScanStatus, Store } from './types';

/** Almacenamiento en memoria: para pruebas. */
export class MemoryStore implements Store {
  products = new Map<string, Product>();
  meta = new Map<string, string>();
  scans = new Map<string, Scan>();
  async getProduct(code: string) { return this.products.get(code); }
  async upsertProducts(items: Product[]) { for (const p of items) this.products.set(p.code, p); }
  async deleteProducts(codes: string[]) { for (const c of codes) this.products.delete(c); }
  async clearProducts() { this.products.clear(); }
  async countProducts() { return this.products.size; }
  async getMeta(k: string) { return this.meta.get(k) ?? null; }
  async setMeta(k: string, v: string) { this.meta.set(k, v); }
  async addScan(s: Scan) { this.scans.set(s.id, s); }
  async hasScan(kind: ScanKind, zoneId: string, count: number, code: string) {
    return [...this.scans.values()].some(s => s.kind === kind && s.zoneId === zoneId && s.count === count && s.code === code && s.status !== 'rejected');
  }
  async pendingScans(limit: number) {
    return [...this.scans.values()].filter(s => s.status === 'pending').sort((a, b) => a.scannedAt.localeCompare(b.scannedAt)).slice(0, limit);
  }
  async setScanStatus(u: { id: string; status: ScanStatus; reason: string | null }[]) {
    for (const x of u) { const s = this.scans.get(x.id); if (s) { s.status = x.status; s.reason = x.reason; } }
  }
  async countScans(status: ScanStatus) { return [...this.scans.values()].filter(s => s.status === status).length; }
  async getScan(id: string) { return this.scans.get(id); }
  async deleteScan(id: string) { this.scans.delete(id); }
  async updateScanQuantity(id: string, q: number) { const s = this.scans.get(id); if (s) s.quantity = q; }
  async clearScans(statuses: ScanStatus[]) { for (const [k, s] of this.scans) if (statuses.includes(s.status)) this.scans.delete(k); }
  async deleteMetaPrefix(prefix: string) { for (const k of [...this.meta.keys()]) if (k.startsWith(prefix)) this.meta.delete(k); }
  async listScans(p: { zoneId: string; count: number; kind: ScanKind; limit: number }) {
    return [...this.scans.values()].filter(s => s.zoneId === p.zoneId && s.count === p.count && s.kind === p.kind)
      .sort((a, b) => b.scannedAt.localeCompare(a.scannedAt)).slice(0, p.limit);
  }
}
