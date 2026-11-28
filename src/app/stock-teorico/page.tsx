"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { format } from "date-fns";
import PageHeader from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ExportButton } from "@/components/export-button";
import { useToast } from "@/hooks/use-toast";
import { useServerPage, type ServerPageQuery } from "@/hooks/use-server-page";
import { useUser, useDoc, useMemoFirebase, useFirestore, doc } from "@/auth";
import type { User as AppUser } from "@/lib/data";
import { parseStockTable, type StockParse } from "@/lib/stock-import";
import {
    clearStock, getStockAdjustments, getStockDiffBySku, getStockDiffPage, getStockSummary, importStockBatch, type StockSummary,
} from "@/lib/actions";
import { FileSpreadsheet, Loader2, Search, Upload } from "lucide-react";

const BATCH = 5000;
const PAGE = 20;

const STATUS: Record<string, { label: string; className: string }> = {
    ok: { label: "OK", className: "bg-green-100 text-green-800" },
    faltante: { label: "Faltante", className: "bg-red-100 text-red-800" },
    sobrante: { label: "Sobrante", className: "bg-amber-100 text-amber-800" },
    sku_distinto: { label: "SKU distinto", className: "bg-purple-100 text-purple-800" },
};

const col = (i: number) => String.fromCharCode(65 + i);

function downloadTemplate() {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([["Serie", "SKU"], ["ABC123456", "SKU-0001"]]);
    // Columna Serie como texto: evita que Excel convierta series largas a notación científica.
    ws["!cols"] = [{ wch: 24 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, ws, "Stock");
    XLSX.writeFile(wb, "plantilla-stock-teorico.xlsx");
}

export default function StockTeoricoPage() {
    const { user } = useUser();
    const { toast } = useToast();
    const ref = useMemoFirebase(() => user ? doc(useFirestore(), "users", user.uid) : null, [user]);
    const { data: profile } = useDoc<AppUser>(ref);
    const company = profile?.company;

    const [summary, setSummary] = useState<StockSummary | null>(null);
    const [summaryError, setSummaryError] = useState<string | null>(null);
    const [parsed, setParsed] = useState<(StockParse & { fileName: string }) | null>(null);
    const [replace, setReplace] = useState(true);
    const [progress, setProgress] = useState<number | null>(null);
    const [filter, setFilter] = useState("diferencias");
    const [bySku, setBySku] = useState<any[]>([]);
    const fileRef = useRef<HTMLInputElement>(null);

    const loadSummary = useCallback(async () => {
        if (!company) return;
        const r = await getStockSummary(company);
        setSummary(r.data); setSummaryError(r.error);
        const s = await getStockDiffBySku(company);
        setBySku(s.data);
    }, [company]);
    useEffect(() => { loadSummary(); }, [loadSummary]);

    const fetchPage = useMemo(() => company
        ? (q: ServerPageQuery) => getStockDiffPage(company, q)
        : null, [company]);
    const diff = useServerPage<any>(fetchPage, { pageSize: PAGE, filter });

    const onFile = async (f: File | undefined) => {
        if (!f) return;
        try {
            const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
            const sheet = wb.Sheets[wb.SheetNames[0]];
            const table = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });
            const p = parseStockTable(table);
            setParsed({ ...p, fileName: f.name });
            if (!p.rows.length) toast({ title: "No se encontraron filas", description: "El archivo necesita una columna Serie y una columna SKU.", variant: "destructive" });
        } catch (e: any) {
            toast({ title: "No se pudo leer el archivo", description: e.message, variant: "destructive" });
        }
    };

    const runImport = async () => {
        if (!parsed || !company || !user) return;
        setProgress(0);
        let imported = 0, invalid = 0;
        for (let i = 0; i < parsed.rows.length; i += BATCH) {
            const r = await importStockBatch(company, user.uid, parsed.rows.slice(i, i + BATCH), replace && i === 0);
            if ("error" in r && r.error) {
                setProgress(null);
                toast({ title: "Error al importar", description: `${r.error} (se importaron ${imported} filas antes del error)`, variant: "destructive" });
                loadSummary(); diff.reload();
                return;
            }
            imported += (r as any).imported; invalid += (r as any).invalid;
            setProgress(Math.round(((i + BATCH) / parsed.rows.length) * 100));
        }
        setProgress(null); setParsed(null);
        if (fileRef.current) fileRef.current.value = "";
        toast({ title: "Stock teórico importado", description: `${imported.toLocaleString("es")} series${invalid ? `, ${invalid} filas inválidas` : ""}.` });
        loadSummary(); diff.reload();
    };

    const onClear = async () => {
        if (!company) return;
        const r = await clearStock(company);
        toast({ title: r.error ? "Error" : "Stock teórico borrado", description: r.error ?? r.success, variant: r.error ? "destructive" : undefined });
        loadSummary(); diff.reload();
    };

    const exportDiff = async () => {
        if (!company) return [];
        const r = await getStockDiffPage(company, { pageSize: 0, filter });
        return r.rows.map((x: any) => ({
            Serie: x.serial, Estado: STATUS[x.status]?.label ?? x.status, "SKU teórico": x.skuTeorico ?? "", "SKU contado": x.skuContado ?? "",
            Descripción: x.description ?? "", Conteos: x.counts ?? "", Zonas: x.zones ?? "",
        }));
    };
    const exportAdjustments = async () => {
        if (!company) return [];
        const rows = await getStockAdjustments(company);
        const bySkuAdj = new Map<string, number>();
        for (const r of rows) bySkuAdj.set(r.sku, (bySkuAdj.get(r.sku) ?? 0) + r.cantidad);
        return [
            { sheetName: "Ajustes por SKU", data: [...bySkuAdj].filter(([, q]) => q !== 0).map(([sku, q]) => ({ SKU: sku, Cantidad: q, Tipo: q > 0 ? "ALTA" : "BAJA" })) },
            { sheetName: "Detalle por serie", data: rows.map((r: any) => ({ SKU: r.sku, Serie: r.serial, Tipo: r.tipo, Cantidad: r.cantidad, Motivo: r.motivo })) },
        ];
    };

    const has = (summary?.total ?? 0) > 0;
    const cards = summary && [
        { label: "Stock teórico", value: summary.total, sub: `${summary.skus.toLocaleString("es")} SKUs` },
        { label: "Encontradas OK", value: summary.ok, className: "text-green-700" },
        { label: "Faltantes", value: summary.faltante, className: "text-red-700" },
        { label: "Sobrantes", value: summary.sobrante, className: "text-amber-700" },
        { label: "SKU distinto", value: summary.sku_distinto, className: "text-purple-700" },
    ];

    return (
        <div className="grid flex-1 items-start gap-4 p-4 sm:px-6 sm:py-0 md:gap-6">
            <PageHeader title="Stock teórico y diferencias"
                description="Importá el stock del sistema (serie y SKU) y comparalo con lo contado. Una serie cuenta como encontrada si se leyó en cualquier conteo.">
                <ExportButton getData={exportAdjustments} filename="ajustes-inventario-erp" disabled={!has} />
            </PageHeader>

            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2"><FileSpreadsheet className="h-5 w-5" />Importar desde Excel</CardTitle>
                    <CardDescription>
                        Primera hoja con dos columnas: <b>Serie</b> y <b>SKU</b> (con ese encabezado, o A = Serie y B = SKU).
                        Conviene formatear la columna Serie como texto para que Excel no recorte series largas.{" "}
                        <button className="underline" onClick={downloadTemplate}>Descargar plantilla</button>
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    <Input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="max-w-md" onChange={e => onFile(e.target.files?.[0])} disabled={progress !== null} />
                    {parsed && (
                        <div className="space-y-2 text-sm">
                            <div>
                                <b>{parsed.fileName}</b>: {parsed.rows.length.toLocaleString("es")} series ·
                                columna Serie = {col(parsed.serialCol)}, SKU = {col(parsed.skuCol)}{parsed.hasHeader ? " (por encabezado)" : " (sin encabezado)"}
                                {parsed.empty > 0 && ` · ${parsed.empty} filas sin serie o SKU (se ignoran)`}
                                {parsed.duplicated > 0 && ` · ${parsed.duplicated} series repetidas (queda la última)`}
                            </div>
                            {parsed.suspicious.length > 0 && (
                                <p className="text-destructive">
                                    Atención: algunas series vienen como número y Excel les cambió los últimos dígitos (por ej. {parsed.suspicious.slice(0, 3).join(", ")}).
                                    Formateá la columna como texto y volvé a exportar el archivo.
                                </p>
                            )}
                            <Table>
                                <TableHeader><TableRow><TableHead>Serie</TableHead><TableHead>SKU</TableHead></TableRow></TableHeader>
                                <TableBody>{parsed.rows.slice(0, 5).map(r => <TableRow key={r.serial}><TableCell className="font-mono">{r.serial}</TableCell><TableCell>{r.sku}</TableCell></TableRow>)}</TableBody>
                            </Table>
                            <label className="flex items-center gap-2"><Checkbox checked={replace} onCheckedChange={v => setReplace(v === true)} />Reemplazar el stock teórico actual (si no, se agrega y actualiza)</label>
                        </div>
                    )}
                    {progress !== null && <Progress value={progress} className="max-w-md" />}
                </CardContent>
                <CardFooter className="gap-2">
                    <Button disabled={!parsed?.rows.length || progress !== null} onClick={runImport}>
                        {progress !== null ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}Importar
                    </Button>
                    {has && <Button variant="outline" onClick={onClear} disabled={progress !== null}>Borrar stock teórico</Button>}
                    {summary?.importedAt && <span className="text-sm text-muted-foreground">Última importación: {format(new Date(summary.importedAt), "dd/MM/yyyy HH:mm")}</span>}
                </CardFooter>
            </Card>

            {summaryError && <p className="text-destructive">{summaryError}</p>}
            {cards && (
                <div className="grid gap-4 grid-cols-2 md:grid-cols-5">
                    {cards.map(c => (
                        <Card key={c.label}><CardHeader className="pb-2"><CardDescription>{c.label}</CardDescription>
                            <CardTitle className={`text-2xl ${c.className ?? ""}`}>{c.value.toLocaleString("es")}</CardTitle>
                            {c.sub && <div className="text-xs text-muted-foreground">{c.sub}</div>}</CardHeader></Card>
                    ))}
                </div>
            )}

            <Tabs defaultValue="serie">
                <TabsList><TabsTrigger value="serie">Por serie</TabsTrigger><TabsTrigger value="sku">Por SKU</TabsTrigger></TabsList>
                <TabsContent value="serie">
                    <Card>
                        <CardHeader className="pb-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <Select value={filter} onValueChange={setFilter}>
                                    <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="diferencias">Solo diferencias</SelectItem>
                                        <SelectItem value="faltante">Faltantes</SelectItem>
                                        <SelectItem value="sobrante">Sobrantes</SelectItem>
                                        <SelectItem value="sku_distinto">SKU distinto</SelectItem>
                                        <SelectItem value="ok">OK</SelectItem>
                                        <SelectItem value="all">Todas</SelectItem>
                                    </SelectContent>
                                </Select>
                                <div className="relative w-full sm:max-w-xs">
                                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                                    <Input placeholder="Buscar serie, SKU o zona…" className="pl-8 h-9" value={diff.search} onChange={e => diff.setSearch(e.target.value)} />
                                </div>
                                <ExportButton getData={exportDiff} filename="diferencias-stock-teorico" disabled={!company} />
                            </div>
                        </CardHeader>
                        <CardContent className="overflow-x-auto">
                            <Table>
                                <TableHeader><TableRow>
                                    <TableHead>Serie</TableHead><TableHead>Estado</TableHead><TableHead>SKU teórico</TableHead><TableHead>SKU contado</TableHead>
                                    <TableHead>Descripción</TableHead><TableHead>Conteos</TableHead><TableHead>Zonas</TableHead>
                                </TableRow></TableHeader>
                                <TableBody>
                                    {diff.rows.map((r: any) => (
                                        <TableRow key={r.serial}>
                                            <TableCell className="font-mono">{r.serial}</TableCell>
                                            <TableCell><Badge variant="secondary" className={STATUS[r.status]?.className}>{STATUS[r.status]?.label ?? r.status}</Badge></TableCell>
                                            <TableCell>{r.skuTeorico ?? "-"}</TableCell>
                                            <TableCell>{r.skuContado ?? (r.status === "sobrante" ? "(sin maestro)" : "-")}</TableCell>
                                            <TableCell className="max-w-56 truncate" title={r.description ?? ""}>{r.description ?? "-"}</TableCell>
                                            <TableCell>{r.counts ? r.counts.split(",").map((c: string) => `C${c}`).join(" ") : "-"}</TableCell>
                                            <TableCell className="max-w-40 truncate" title={r.zones ?? ""}>{r.zones ?? "-"}</TableCell>
                                        </TableRow>
                                    ))}
                                    {diff.rows.length === 0 && (
                                        <TableRow><TableCell colSpan={7} className="h-20 text-center text-muted-foreground">
                                            {diff.error || (diff.isLoading ? "Cargando…" : has ? "Sin filas para este filtro." : "Todavía no hay stock teórico importado.")}
                                        </TableCell></TableRow>
                                    )}
                                </TableBody>
                            </Table>
                        </CardContent>
                        {diff.totalPages > 1 && (
                            <CardFooter className="flex items-center justify-between pt-3 border-t">
                                <span className="text-xs text-muted-foreground">Página {diff.page} de {diff.totalPages} · {diff.total.toLocaleString("es")} series</span>
                                <div className="flex gap-2">
                                    <Button variant="outline" size="sm" onClick={() => diff.setPage(p => Math.max(1, p - 1))} disabled={diff.page === 1}>Ant.</Button>
                                    <Button variant="outline" size="sm" onClick={() => diff.setPage(p => Math.min(diff.totalPages, p + 1))} disabled={diff.page === diff.totalPages}>Sig.</Button>
                                </div>
                            </CardFooter>
                        )}
                    </Card>
                </TabsContent>
                <TabsContent value="sku">
                    <Card>
                        <CardHeader className="pb-3 flex-row items-center justify-between">
                            <CardTitle className="text-lg">Diferencias por SKU</CardTitle>
                            <ExportButton filename="diferencias-por-sku" disabled={!bySku.length}
                                data={bySku.map(s => ({ SKU: s.sku, Descripción: s.description ?? "", Teórico: s.teorico, Contado: s.contado, OK: s.ok, Faltantes: s.faltantes, Sobrantes: s.sobrantes, Diferencia: s.diferencia }))} />
                        </CardHeader>
                        <CardContent className="overflow-x-auto">
                            <Table>
                                <TableHeader><TableRow>
                                    <TableHead>SKU</TableHead><TableHead>Descripción</TableHead><TableHead className="text-right">Teórico</TableHead>
                                    <TableHead className="text-right">Contado</TableHead><TableHead className="text-right">Faltantes</TableHead>
                                    <TableHead className="text-right">Sobrantes</TableHead><TableHead className="text-right">Diferencia</TableHead>
                                </TableRow></TableHeader>
                                <TableBody>
                                    {bySku.slice(0, 500).map(s => (
                                        <TableRow key={s.sku}>
                                            <TableCell className="font-medium">{s.sku}</TableCell>
                                            <TableCell className="max-w-64 truncate" title={s.description ?? ""}>{s.description ?? "-"}</TableCell>
                                            <TableCell className="text-right">{s.teorico}</TableCell>
                                            <TableCell className="text-right">{s.contado}</TableCell>
                                            <TableCell className="text-right text-red-700">{s.faltantes || ""}</TableCell>
                                            <TableCell className="text-right text-amber-700">{s.sobrantes || ""}</TableCell>
                                            <TableCell className={`text-right font-semibold ${s.diferencia < 0 ? "text-red-700" : s.diferencia > 0 ? "text-amber-700" : ""}`}>{s.diferencia > 0 ? `+${s.diferencia}` : s.diferencia}</TableCell>
                                        </TableRow>
                                    ))}
                                    {bySku.length === 0 && <TableRow><TableCell colSpan={7} className="h-20 text-center text-muted-foreground">Sin datos.</TableCell></TableRow>}
                                </TableBody>
                            </Table>
                            {bySku.length > 500 && <p className="mt-2 text-xs text-muted-foreground">Se muestran los 500 SKUs con más diferencia. La exportación trae todos.</p>}
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>
        </div>
    );
}
