
"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { zoneBuilderSchema, userSchema, zoneSchema, eanProductSchema } from "./schemas";
import type { Product, User, Zone } from "./data";
import type { CountsReportItem } from "./actions.d";

const API_AGENT_URL = process.env.API_AGENT_URL;
const API_AGENT_TOKEN = process.env.API_AGENT_TOKEN;

// --- Caché corta para datos que cambian poco (zonas, usuarios, maestro de productos) ---
// Las lecturas GET se guardan 45 s en memoria del servidor. Cualquier alta/edición/baja
// (POST/PUT/DELETE) sobre el mismo grupo la invalida, así quien hace el cambio lo ve al instante.
const CACHE_TTL_MS = 45_000;
const CACHE_GROUPS = ["/api/zones", "/api/users", "/api/products"];
const agentCache = new Map<string, { expires: number; value: any }>();

function cacheGroup(endpoint: string) {
    return CACHE_GROUPS.find(g => endpoint === g || endpoint.startsWith(g + "?") || endpoint.startsWith(g + "/"));
}

async function fetchFromAgent(endpoint: string, options: RequestInit = {}) {
    const method = (options.method || "GET").toUpperCase();
    const group = cacheGroup(endpoint);
    if (group && method !== "GET") {
        for (const key of agentCache.keys()) if (cacheGroup(key) === group) agentCache.delete(key);
    }
    // No se cachean los lotes de "Actualizar Maestro" (son grandes y se leen una sola vez).
    const cacheable = group && method === "GET" && !endpoint.includes("lastDocId=");
    if (cacheable) {
        const hit = agentCache.get(endpoint);
        if (hit && hit.expires > Date.now()) return hit.value;
    }
    const value = await fetchFromAgentUncached(endpoint, options);
    if (cacheable) agentCache.set(endpoint, { expires: Date.now() + CACHE_TTL_MS, value });
    return value;
}

async function fetchFromAgentUncached(endpoint: string, options: RequestInit = {}) {
    if (!API_AGENT_URL || !API_AGENT_TOKEN) throw new Error("Configuración de API incompleta.");
    const url = `${API_AGENT_URL}${endpoint}`;
    const headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${API_AGENT_TOKEN}`, ...options.headers };
    try {
        const response = await fetch(url, { ...options, headers, next: { revalidate: 0 } });
        if (!response.ok) {
            const err = await response.json().catch(() => ({ message: response.statusText }));
            throw new Error(err.message || `Error ${response.status}`);
        }
        const ct = response.headers.get("content-type");
        return ct && ct.includes("application/json") ? await response.json() : { success: true };
    } catch (error: any) { throw new Error(error.message || "Error de conexión."); }
}

export async function testAgentConnection() {
    try {
        const r = await fetchFromAgent('/api/health');
        return { success: "Conexión exitosa con el agente." };
    } catch (e: any) { return { error: e.message }; }
}

export async function syncAuthToMySQL(user: { uid: string; email: string | null; name: string | null; }, initiatorId: string, company: User['company'] = 'BT') {
    const payload = { id: user.uid, email: user.email, name: user.name || user.email?.split('@')[0], company, role: 'user' };
    try {
        await fetchFromAgent('/api/users/sync', { method: 'POST', body: JSON.stringify(payload) });
        revalidatePath("/users");
        return { success: "Sincronizado." };
    } catch (e: any) { return { error: e.message }; }
}

export async function addZonesBatch(userId: string, company: User['company'], data: z.infer<typeof zoneBuilderSchema>) {
    try {
        await fetchFromAgent('/api/zones/batch', { method: 'POST', body: JSON.stringify({ ...data, company }) });
        revalidatePath("/zones");
        return { success: "Zonas creadas." };
    } catch (e: any) { return { error: e.message }; }
}

export async function getProductsPage({ type, search, limit }: { type: 'ean' | 'serie'; search?: string; limit?: number; }) {
    try {
        const q = new URLSearchParams({ type });
        if (search) q.set('search', search);
        if (limit) q.set('limit', String(limit));
        const data: any[] = await fetchFromAgent(`/api/products?${q.toString()}`);
        return { products: data.map(p => ({ ...p, id: p.code })), error: null };
    } catch (e: any) { return { products: [], error: e.message }; }
}

export async function addScansBatch(userId: string, scans: any[], zoneId: string, zoneName: string, countNumber: number) {
    try {
        await fetchFromAgent('/api/scans/ean-batch', { method: 'POST', body: JSON.stringify({ userId, scans, zoneId, zoneName, countNumber }) });
        revalidatePath("/dashboard");
        return { success: "Carga completada." };
    } catch (e: any) { return { error: e.message }; }
}

export async function addSerialsBatch(userId: string, serials: string[], zoneId: string, countNumber: number) {
    try {
        await fetchFromAgent('/api/scans/series-batch', { method: 'POST', body: JSON.stringify({ userId, serials, zoneId, countNumber }) });
        revalidatePath("/dashboard");
        return { success: "Series cargadas." };
    } catch (e: any) { return { error: e.message }; }
}

export async function getSeriesCountsReportData(company: string) {
    try { return await fetchFromAgent(`/api/reports/counts-report/series?company=${company}`); }
    catch (e) { return []; }
}

export async function getSkuSummaryData(company: string) {
    try { return await fetchFromAgent(`/api/reports/sku-summary/all?company=${company}`); }
    catch (e) { return []; }
}

export async function getSkuSummaryByZoneData(company: string, zoneId?: string | null) {
    try {
        const q = new URLSearchParams({ company });
        if (zoneId && zoneId !== 'all') q.set('zoneId', zoneId);
        return await fetchFromAgent(`/api/reports/sku-summary/by-zone?${q.toString()}`);
    } catch (e) { return []; }
}

export async function getZoneSummaryData(company: string) {
    try { return await fetchFromAgent(`/api/reports/zone-summary/ean?company=${company}`); }
    catch (e) { return []; }
}

export async function getZoneSummarySeriesData(company: string) {
    try { return await fetchFromAgent(`/api/reports/zone-summary/series?company=${company}`); }
    catch (e) { return []; }
}

export async function getDashboardStatsServer(userId: string) {
    try { return await fetchFromAgent(`/api/dashboard-stats/${userId}`); }
    catch (e: any) { throw e; }
}

export async function getZones(company: string): Promise<Zone[]> {
    try { return await fetchFromAgent(`/api/zones?company=${company}`); }
    catch (e) { return []; }
}

export async function refreshProductsInLocalStorage(startAfter?: string) {
    try {
        // En el primer lote también se pide el total real (antes se usaba el tamaño del lote).
        const [rows, count] = await Promise.all([
            fetchFromAgent(`/api/products?limit=20000&lastDocId=${encodeURIComponent(startAfter || '')}`),
            startAfter ? Promise.resolve(null) : fetchFromAgent('/api/products/count').catch(() => null),
        ]);
        // Solo los campos que usa el escaneo offline: menos datos hacia el navegador.
        const data = (rows as any[]).map(p => ({ code: p.code, sku: p.sku, description: p.description, type: p.type }));
        return { data, lastDocId: data.length > 0 ? data[data.length-1].code : null, totalProducts: count?.total ?? data.length, error: null };
    } catch (e: any) { return { error: e.message, data: null, lastDocId: null, totalProducts: 0 }; }
}

export async function refreshZonesInLocalStorage(companyId: string) {
    try {
        const data = await fetchFromAgent(`/api/zones?company=${companyId}`);
        return { data, error: null };
    } catch (e: any) { return { error: e.message, data: null }; }
}

// --- Funciones restauradas del commit 3efb792 (perdidas en 642590d) ---

export async function syncAllCompanyUsers(initiatorId: string, company: User['company']) {
  try {
    const result = await fetchFromAgent('/api/users/bulk-sync', {
        method: 'POST',
        body: JSON.stringify({ company }),
    });
    revalidatePath("/users");
    return { success: result.message };
  } catch (error: any) {
      console.error("Error in syncAllCompanyUsers:", error);
      return { error: `Error al sincronizar usuarios: ${error.message}` };
  }
}

export async function createUser(data: z.infer<typeof userSchema>, initiatorId: string) {
    try {
        const result = await fetchFromAgent('/api/users/create', {
            method: 'POST',
            body: JSON.stringify(data),
        });
        revalidatePath("/users");
        return { success: result.message };
    } catch (error: any) {
        return { error: error.message };
    }
}

export async function updateUser(userId: string, data: z.infer<typeof userSchema>, initiatorId: string) {
   try {
        const result = await fetchFromAgent(`/api/users/${userId}`, {
            method: 'PUT',
            body: JSON.stringify(data),
        });
        revalidatePath("/users");
        return { success: result.message };
    } catch (error: any) {
        return { error: error.message };
    }
}

export async function deleteUser(userId: string, initiatorId: string) {
  try {
    const result = await fetchFromAgent(`/api/users/${userId}`, { method: 'DELETE' });
    revalidatePath("/users");
    return { success: result.message };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function updateZone(data: z.infer<typeof zoneSchema>, initiatorId: string) {
    if (!data.id) return { error: "ID de zona no proporcionado." };
    try {
        const result = await fetchFromAgent(`/api/zones/${data.id}`, {
            method: 'PUT',
            body: JSON.stringify({ name: data.name, description: data.description }),
        });
        revalidatePath("/zones");
        return { success: result.message };
    } catch (error: any) {
        return { error: error.message };
    }
}

export async function deleteZone(zoneId: string, initiatorId: string) {
    try {
        const result = await fetchFromAgent(`/api/zones/${zoneId}`, { method: 'DELETE' });
        revalidatePath("/zones");
        return { success: result.message };
    } catch (error: any) {
        return { error: error.message };
    }
}

export async function deleteZones(
  initiatorId: string,
  options: { all: boolean; from?: string; to?: string },
  company: User['company']
): Promise<{ success?: string; error?: string }> {
  try {
    const payload = { ...options, company };
    const result = await fetchFromAgent('/api/zones/batch-delete', {
        method: 'POST',
        body: JSON.stringify(payload),
    });
    revalidatePath("/zones");
    return { success: result.message };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function addEanProduct(data: z.infer<typeof eanProductSchema>, userId: string) {
    return addProduct(data, 'ean', "/articles-ean");
}

export async function addSeriesProduct(data: z.infer<typeof eanProductSchema>, userId: string) {
    return addProduct(data, 'serie', "/articles-series");
}

async function addProduct(data: z.infer<typeof eanProductSchema>, type: 'ean' | 'serie', revalidate: string) {
    try {
        await fetchFromAgent('/api/products', {
            method: 'POST',
            body: JSON.stringify({ ...data, type }),
        });
        revalidatePath(revalidate);
        return { success: `Artículo "${data.code}" creado con éxito.` };
    } catch (error: any) {
        return { error: error.message };
    }
}

type CsvProduct = { code: string; sku: string; description: string; };

async function processProductCsv(products: CsvProduct[], type: 'ean' | 'serie', userId: string) {
    if (!products || products.length === 0) return { error: "No se proporcionaron productos." };
    const path = type === 'ean' ? "/articles-ean" : "/articles-series";
    
    try {
        const result = await fetchFromAgent('/api/products/batch', {
            method: 'POST',
            body: JSON.stringify({ products, type }),
        });
        revalidatePath(path);
        return { success: result.message };
    } catch (error: any) {
        return { error: error.message };
    }
}

export async function addEanProductsFromCsv(products: CsvProduct[], userId: string) {
    return processProductCsv(products, 'ean', userId);
}

export async function addSeriesProductsFromCsvChunk(products: CsvProduct[], userId: string) {
    if (!products || products.length === 0) return { error: "No se proporcionaron productos para este lote." };

    try {
        const result = await fetchFromAgent('/api/products/batch', {
            method: 'POST',
            body: JSON.stringify({ products, type: 'serie' }),
        });
        // No revalidate here to avoid doing it on every chunk
        return { success: true, count: result.count };
    } catch (error: any) {
        return { error: error.message };
    }
}

export async function deleteAllProducts(type: 'ean' | 'serie', userId: string) {
    try {
        const result = await fetchFromAgent(`/api/products/type/${type}`, { method: 'DELETE' });
        const path = type === 'ean' ? "/articles-ean" : "/articles-series";
        revalidatePath(path);
        return { success: result.message };
    } catch (error: any) {
        return { error: error.message };
    }
}

type StagedScan = {
    ean: string;
    sku: string;
    description: string;
    quantity: number;
    lastScannedAt: string;
}

export async function deleteScanByEan(ean: string, userId: string) {
    try {
        await fetchFromAgent(`/api/scans/ean/${ean}`, { method: 'DELETE' });
        return { success: `Escaneos para ${ean} eliminados.` };
    } catch(error: any) {
        return { error: error.message };
    }
}

export async function deleteAllScans(userId: string) {
    try {
        await fetchFromAgent('/api/scans/all', { method: 'DELETE' });
        revalidatePath("/scans");
        revalidatePath("/dashboard");
        revalidatePath("/company-sessions");
        return { success: `Todos los escaneos han sido eliminados.` };
    } catch (error: any) {
        return { error: error.message };
    }
}

export async function getFlatSerialScans(companyId: string) {
    try {
        const flatSerialScans = await fetchFromAgent(`/api/reports/flat-serial-scans?company=${companyId}`);
        return { flatSerialScans, error: null };
    } catch (error: any) {
        return { flatSerialScans: [], error: error.message };
    }
}

export async function getFlatEanScans(companyId: string) {
    try {
        const flatEanScans = await fetchFromAgent(`/api/reports/flat-ean-scans?company=${companyId}`);
        return { flatEanScans, error: null };
    } catch (error: any) {
        return { flatEanScans: [], error: error.message };
    }
}

export async function deleteSingleSerialScan(serialNumber: string, countNumber: number, userId: string, zoneName: string) {
    try {
        await fetchFromAgent(`/api/scans/series/${serialNumber}`, {
            method: 'DELETE',
            body: JSON.stringify({ countNumber, userId, zoneName }),
        });
        revalidatePath("/serials-history");
        return { success: `Escaneo para la serie ${serialNumber} eliminado.` };
    } catch (error: any) {
        return { error: error.message };
    }
}

export async function deleteCompanySession(
  sessionId: string,
  sessionType: 'ean' | 'serie',
  initiatorId: string
): Promise<{ success?: string; error?: string }> {
    try {
        const result = await fetchFromAgent(`/api/sessions/company`, {
            method: 'DELETE',
            body: JSON.stringify({ sessionId, sessionType }),
        });
        revalidatePath("/company-sessions");
        return { success: result.message };
    } catch (error: any) {
        return { error: error.message };
    }
}

export async function getEanChartData(company: string) {
      try {
        return await fetchFromAgent(`/api/reports/ean-chart-data?company=${company}`);
    } catch (error: any) {
        console.error("Server Action Error: getEanChartData", error);
        return [];
    }
}

export async function getSeriesChartData(company: string) {
      try {
        return await fetchFromAgent(`/api/reports/series-chart-data?company=${company}`);
    } catch (error: any) {
        console.error("Server Action Error: getSeriesChartData", error);
        return [];
    }
}

export async function getUsers(company: string) {
    try {
        return await fetchFromAgent(`/api/users?company=${company}`);
    } catch (error: any) {
        console.error("Server Action Error: getUsers", error);
        return [];
    }
}

export async function getEanSessions(userId: string): Promise<{ data: any[] | null; error: string | null, debugData?: any }> {
    try {
        const data = await fetchFromAgent(`/api/sessions/ean?userId=${userId}`);
        return { data, error: null };
    } catch (error: any) {
        return { data: null, error: error.message };
    }
}

export async function getSeriesScans(userId: string): Promise<{ data: any[] | null; error: string | null, debugData?: any }> {
    try {
        const data = await fetchFromAgent(`/api/scans/series?userId=${userId}`);
        return { data, error: null };
    } catch (error: any) {
        return { data: null, error: error.message };
    }
}

export async function getCompanyEanSessions(company: string): Promise<{ data: any[] | null; error: string | null }> {
    try {
        const data = await fetchFromAgent(`/api/sessions/company/ean?company=${company}`);
        return { data, error: null };
    } catch (error: any) {
        return { data: null, error: error.message };
    }
}

export async function getCompanySeriesScans(company: string): Promise<{ data: any[] | null; error: string | null }> {
    try {
        const data = await fetchFromAgent(`/api/sessions/company/series?company=${company}`);
        return { data, error: null };
    } catch (error: any) {
        return { data: null, error: error.message };
    }
}

export async function getCountsReportData(company: string): Promise<CountsReportItem[]> {
    try {
        return await fetchFromAgent(`/api/reports/counts-report/ean?company=${company}`);
    } catch (error: any) {
        console.error("Server Action Error: getCountsReportData", error);
        return [];
    }
}

export async function getArchivedInventoryDetails(inventoryId: string, company: string): Promise<{ data: any; error: string | null }> {
    if (!inventoryId || !company) return { data: null, error: "ID de inventario y empresa son requeridos." };
    try {
        const data = await fetchFromAgent(`/api/inventory/archives/${inventoryId}?company=${company}`);
        return { data, error: null };
    } catch (error: any) {
        return { data: null, error: error.message };
    }
}

// --- Funciones restauradas del commit 3efb792 (perdidas en 642590d) ---

export async function archiveAndClearInventory(userId: string, company: string, name: string): Promise<{ success?: string; error?: string }> {
    try {
        const result = await fetchFromAgent('/api/inventory/archive', {
            method: 'POST',
            body: JSON.stringify({ userId, company, name }),
        });
        revalidatePath("/admin/inventory");
        revalidatePath("/dashboard");
        revalidatePath("/scans");
        revalidatePath("/serials-history");
        return { success: result.message };
    } catch (error: any) {
        return { error: error.message };
    }
}

export async function getArchivedInventories(company: string): Promise<any[] | null> {
    if (!company) return null;
    try {
        return await fetchFromAgent(`/api/inventory/archives?company=${company}`);
    } catch (error) {
        console.error("Server Action Error: getArchivedInventories", error);
        return null;
    }
}

export async function deleteArchivedInventory(inventoryId: string, company: string): Promise<{ success?: string; error?: string }> {
  if (!inventoryId || !company) return { error: "ID de inventario y empresa son requeridos." };
  try {
    const result = await fetchFromAgent(`/api/inventory/archives/${inventoryId}?company=${company}`, {
      method: 'DELETE',
    });
    revalidatePath("/admin/inventory");
    return { success: result.message };
  } catch (error: any) {
    return { error: error.message };
  }
}

// --- Acciones combinadas ---
// Next.js ejecuta las server actions de a una por vez desde el navegador, así que un
// Promise.all de varias acciones en el cliente igual corre en serie. Estas variantes
// hacen las llamadas en paralelo del lado del servidor y vuelven en un solo viaje.

export async function getDashboardData(userId: string, company: string) {
    return Promise.all([getDashboardStatsServer(userId), getEanChartData(company), getSeriesChartData(company)]);
}



export async function getSkuSummaryByZonePageData(company: string, zoneId?: string | null) {
    return Promise.all([getZones(company), getSkuSummaryByZoneData(company, zoneId)]);
}

// --- Listados paginados en el servidor (el navegador recibe solo la página visible) ---

export type PagedResult<T> = { rows: T[]; total: number; page: number; pageSize: number; error?: string };
type PageQuery = { page?: number; pageSize?: number; search?: string; filter?: string };

function pagedQueryString(params: Record<string, string | number | undefined | null>) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
    return q.toString();
}

async function fetchPaged<T>(path: string, params: Record<string, any>): Promise<PagedResult<T>> {
    try {
        return await fetchFromAgent(`${path}?${pagedQueryString(params)}`);
    } catch (e: any) {
        return { rows: [], total: 0, page: params.page || 1, pageSize: params.pageSize || 0, error: e.message };
    }
}

/** Historial de escaneos de series. pageSize = 0 trae todo (para exportar). */
export async function getSerialScansPage(company: string, { page = 1, pageSize = 15, search }: PageQuery = {}) {
    return fetchPaged<any>("/api/paged/serial-scans", { company, page, pageSize, search });
}

/** Auditoría de series. filter: all | missing_c1 | missing_c2 | needs_c3. pageSize = 0 trae todo. */
export async function getSeriesAuditPage(company: string, { page = 1, pageSize = 15, search, filter }: PageQuery = {}) {
    return fetchPaged<any>("/api/paged/series-audit", { company, page, pageSize, search, filter: filter === "all" ? undefined : filter });
}

/** Resumen de sesiones (sin el detalle de cada escaneo), por empresa o por usuario. */
export async function getSessionsSummary(by: { company?: string; userId?: string }): Promise<{ data: any[]; error: string | null }> {
    try {
        return { data: await fetchFromAgent(`/api/sessions/summary?${pagedQueryString(by)}`), error: null };
    } catch (e: any) {
        return { data: [], error: e.message };
    }
}

/** Detalle de una sesión, se pide al abrir "Ver detalles". */
export async function getSessionDetails(params: { type: "ean" | "serie"; sessionId?: string; userId?: string; zoneId?: string | null; countNumber?: number }) {
    try {
        return { data: await fetchFromAgent(`/api/sessions/details?${pagedQueryString(params as any)}`) as any[], error: null };
    } catch (e: any) {
        return { data: [] as any[], error: e.message as string };
    }
}


// --- Colectoras (APK) ---
export async function getDevices(company: string): Promise<{ data: any[]; error: string | null }> {
    try {
        return { data: await fetchFromAgent(`/api/m/devices?company=${encodeURIComponent(company)}`), error: null };
    } catch (e: any) { return { data: [], error: e.message }; }
}

export async function setDeviceRevoked(deviceId: string, revoked: boolean) {
    try {
        await fetchFromAgent(`/api/m/devices/${encodeURIComponent(deviceId)}/revoke`, { method: "POST", body: JSON.stringify({ revoked }) });
        revalidatePath("/devices");
        return { success: revoked ? "Equipo dado de baja." : "Equipo habilitado." };
    } catch (e: any) { return { error: e.message }; }
}

// --- Gestión del inventario: series fuera del maestro, stock teórico y avance ---

export type UnknownSerial = {
    serial: string; reads: number; counts: string; zones: string | null; users: string | null; firstAt: string;
    suggestedSku: string | null; suggestedDescription: string | null;
};

export async function getUnknownSeries(company: string): Promise<{ data: UnknownSerial[]; error: string | null }> {
    try { return { data: await fetchFromAgent(`/api/inventory/unknown-series?company=${encodeURIComponent(company)}`), error: null }; }
    catch (e: any) { return { data: [], error: e.message }; }
}

export async function getUnknownSeriesCount(company: string): Promise<number> {
    try { return (await fetchFromAgent(`/api/inventory/unknown-series/count?company=${encodeURIComponent(company)}`)).count ?? 0; }
    catch { return 0; }
}

/** Da de alta las series en el maestro (tipo serie). Descripción vacía = la de otro artículo del mismo SKU. */
export async function resolveUnknownSeries(items: { serial: string; sku: string; description?: string }[]) {
    try {
        const r = await fetchFromAgent('/api/inventory/unknown-series/resolve', { method: 'POST', body: JSON.stringify({ items }) });
        // El maestro cambió: se invalida la caché de productos.
        for (const key of agentCache.keys()) if (cacheGroup(key) === '/api/products') agentCache.delete(key);
        revalidatePath('/series-sin-maestro');
        return { success: r.message as string };
    } catch (e: any) { return { error: e.message as string }; }
}

export type StockSummary = { total: number; skus: number; importedAt: string | null; ok: number; faltante: number; sobrante: number; sku_distinto: number };

export async function getStockSummary(company: string): Promise<{ data: StockSummary | null; error: string | null }> {
    try { return { data: await fetchFromAgent(`/api/stock/summary?company=${encodeURIComponent(company)}`), error: null }; }
    catch (e: any) { return { data: null, error: e.message }; }
}

/** Una tanda del Excel. replace = true en la primera tanda borra el stock teórico anterior. */
export async function importStockBatch(company: string, userId: string, rows: { serial: string; sku: string }[], replace: boolean) {
    try {
        const r = await fetchFromAgent('/api/stock/import', { method: 'POST', body: JSON.stringify({ company, userId, rows, replace }) });
        return { imported: r.imported as number, invalid: r.invalid as number, duplicated: r.duplicated as number };
    } catch (e: any) { return { error: e.message as string }; }
}

export async function clearStock(company: string) {
    try { return { success: (await fetchFromAgent(`/api/stock?company=${encodeURIComponent(company)}`, { method: 'DELETE' })).message as string }; }
    catch (e: any) { return { error: e.message as string }; }
}

/** Diferencias por serie. filter: diferencias | ok | faltante | sobrante | sku_distinto. pageSize = 0 trae todo. */
export async function getStockDiffPage(company: string, { page = 1, pageSize = 15, search, filter }: PageQuery = {}) {
    return fetchPaged<any>('/api/stock/diff', { company, page, pageSize, search, status: filter === 'all' ? undefined : filter });
}

export async function getStockDiffBySku(company: string): Promise<{ data: any[]; error: string | null }> {
    try { return { data: await fetchFromAgent(`/api/stock/diff-by-sku?company=${encodeURIComponent(company)}`), error: null }; }
    catch (e: any) { return { data: [], error: e.message }; }
}

export async function getStockAdjustments(company: string): Promise<any[]> {
    return fetchFromAgent(`/api/stock/adjustments?company=${encodeURIComponent(company)}`);
}

export async function getInventoryProgress(company: string): Promise<{ data: any | null; error: string | null }> {
    try { return { data: await fetchFromAgent(`/api/reports/progress?company=${encodeURIComponent(company)}`), error: null }; }
    catch (e: any) { return { data: null, error: e.message }; }
}
