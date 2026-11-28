// Lectura del Excel de stock teórico (columnas Serie y SKU). Sin dependencias de React: se prueba con vitest.
import { normalizeSerial } from "./label";

export type StockRow = { serial: string; sku: string };
export type StockParse = {
    rows: StockRow[];
    serialCol: number; skuCol: number; hasHeader: boolean;
    empty: number;        // filas sin serie o sin SKU
    duplicated: number;   // series repetidas (gana la última)
    suspicious: string[]; // series que Excel guardó como número y perdieron dígitos (ej. 1,23E+15)
};

const SERIAL_RE = /^(n[°ºro.\s]*\s*)?(de\s+)?(serie|serial|series|nro\.?\s*serie|numero\s+de\s+serie|número\s+de\s+serie|sn|s\/n)$/i;
const SKU_RE = /^(sku|art[ií]culo|cod(\.|igo)?\s*(de\s+)?art[ií]culo|c[oó]digo|item|material)$/i;

/** Convierte una celda a texto sin notación científica. Los números de más de 15 dígitos ya llegan dañados desde Excel. */
export function cellText(v: unknown): { text: string; lossy: boolean } {
    if (v === null || v === undefined) return { text: "", lossy: false };
    if (typeof v === "number") {
        if (Number.isSafeInteger(v)) return { text: String(v), lossy: false };
        if (Number.isInteger(v)) return { text: BigInt(v).toString(), lossy: true };
        return { text: String(v), lossy: false };
    }
    return { text: String(v).trim(), lossy: false };
}

/**
 * `table` = filas de la primera hoja (XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true })).
 * Busca las columnas por el encabezado (Serie / SKU); si no hay encabezado reconocible, usa A = Serie y B = SKU.
 */
export function parseStockTable(table: unknown[][]): StockParse {
    const first = (table[0] ?? []).map(c => cellText(c).text.toLowerCase().trim());
    let serialCol = first.findIndex(h => SERIAL_RE.test(h));
    let skuCol = first.findIndex(h => SKU_RE.test(h));
    const hasHeader = serialCol >= 0 && skuCol >= 0;
    if (!hasHeader) { serialCol = 0; skuCol = 1; }
    const out = new Map<string, string>();
    let empty = 0, total = 0;
    const suspicious: string[] = [];
    for (let i = hasHeader ? 1 : 0; i < table.length; i++) {
        const r = table[i] ?? [];
        if (r.every(c => cellText(c).text === "")) continue; // fila en blanco
        const s = cellText(r[serialCol]), k = cellText(r[skuCol]);
        const serial = normalizeSerial(s.text), sku = k.text;
        if (!serial || !sku) {
            // Sin encabezado, la primera fila puede ser un título: no cuenta como error.
            if (!(i === 0 && !hasHeader)) empty++;
            continue;
        }
        if (s.lossy && suspicious.length < 20) suspicious.push(serial);
        total++;
        out.set(serial, sku);
    }
    return {
        rows: [...out].map(([serial, sku]) => ({ serial, sku })),
        serialCol, skuCol, hasHeader, empty, duplicated: total - out.size, suspicious,
    };
}
