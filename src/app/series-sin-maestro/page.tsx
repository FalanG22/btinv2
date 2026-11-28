"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ExportButton } from "@/components/export-button";
import { useToast } from "@/hooks/use-toast";
import { useUser, useDoc, useMemoFirebase, useFirestore, doc } from "@/auth";
import type { User as AppUser } from "@/lib/data";
import { getUnknownSeries, resolveUnknownSeries, type UnknownSerial } from "@/lib/actions";
import { Loader2, RefreshCw } from "lucide-react";

type Draft = { sku: string; description: string };

export default function UnknownSeriesPage() {
    const { user } = useUser();
    const { toast } = useToast();
    const ref = useMemoFirebase(() => user ? doc(useFirestore(), "users", user.uid) : null, [user]);
    const { data: profile } = useDoc<AppUser>(ref);
    const [rows, setRows] = useState<UnknownSerial[]>([]);
    const [drafts, setDrafts] = useState<Record<string, Draft>>({});
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState<string | null>(null);
    const [search, setSearch] = useState("");

    const load = useCallback(async () => {
        if (!profile?.company) return;
        setLoading(true);
        const r = await getUnknownSeries(profile.company);
        setRows(r.data); setError(r.error); setLoading(false);
        // Precarga el SKU sugerido (sale del stock teórico) sin pisar lo que ya se escribió.
        setDrafts(d => {
            const next = { ...d };
            for (const x of r.data) if (!next[x.serial]) next[x.serial] = { sku: x.suggestedSku ?? "", description: x.suggestedDescription ?? "" };
            return next;
        });
    }, [profile?.company]);
    useEffect(() => { load(); }, [load]);

    const visible = useMemo(() => {
        const s = search.trim().toLowerCase();
        return s ? rows.filter(r => [r.serial, r.zones, r.users, r.suggestedSku].some(v => v?.toLowerCase().includes(s))) : rows;
    }, [rows, search]);
    const ready = visible.filter(r => drafts[r.serial]?.sku.trim());

    const setDraft = (serial: string, patch: Partial<Draft>) =>
        setDrafts(d => ({ ...d, [serial]: { ...(d[serial] ?? { sku: "", description: "" }), ...patch } }));

    const save = async (list: UnknownSerial[], key: string) => {
        const items = list.map(r => ({ serial: r.serial, sku: drafts[r.serial]?.sku.trim() ?? "", description: drafts[r.serial]?.description.trim() ?? "" }))
            .filter(i => i.sku);
        if (!items.length) { toast({ title: "Falta el SKU", description: "Escribí el SKU de la serie para darla de alta.", variant: "destructive" }); return; }
        setSaving(key);
        const r = await resolveUnknownSeries(items);
        setSaving(null);
        toast({ title: r.error ? "Error" : "Maestro actualizado", description: r.error ?? `${r.success} Sus lecturas ya cuentan en los informes.`, variant: r.error ? "destructive" : undefined });
        if (!r.error) load();
    };

    return (
        <div className="grid flex-1 items-start gap-4 p-4 sm:px-6 sm:py-0 md:gap-6">
            <PageHeader
                title="Series fuera del maestro"
                description="Series que se leyeron en el conteo pero no están en el maestro. Al darlas de alta con su SKU, sus lecturas pasan a contar en todos los informes y las colectoras las reciben en la próxima sincronización."
            >
                <ExportButton filename="series-fuera-del-maestro" disabled={!rows.length}
                    data={rows.map(r => ({ Serie: r.serial, Lecturas: r.reads, Conteos: r.counts, Zonas: r.zones, Usuarios: r.users, "Primera lectura": r.firstAt, "SKU sugerido (stock teórico)": r.suggestedSku ?? "" }))} />
            </PageHeader>
            {error && <p className="text-destructive">{error}</p>}
            <div className="flex flex-wrap items-center gap-2">
                <Input className="max-w-xs" placeholder="Buscar serie, zona o usuario…" value={search} onChange={e => setSearch(e.target.value)} />
                <Button variant="outline" size="sm" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Actualizar</Button>
                <Button size="sm" disabled={!ready.length || saving !== null} onClick={() => save(ready, "all")}>
                    {saving === "all" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Dar de alta las {ready.length} que tienen SKU
                </Button>
                <span className="text-sm text-muted-foreground">{rows.length} series pendientes</span>
            </div>
            <Table>
                <TableHeader><TableRow>
                    <TableHead>Serie</TableHead><TableHead>Conteos</TableHead><TableHead>Zonas</TableHead><TableHead>Leída por</TableHead>
                    <TableHead className="w-40">SKU</TableHead><TableHead>Descripción</TableHead><TableHead />
                </TableRow></TableHeader>
                <TableBody>
                    {visible.map(r => (
                        <TableRow key={r.serial}>
                            <TableCell className="font-mono">{r.serial}</TableCell>
                            <TableCell>{r.counts.split(",").filter(Boolean).map(c => <Badge key={c} variant="secondary" className="mr-1">C{c}</Badge>)}</TableCell>
                            <TableCell className="max-w-48 truncate" title={r.zones ?? ""}>{r.zones ?? "-"}</TableCell>
                            <TableCell className="max-w-40 truncate" title={r.users ?? ""}>{r.users ?? "-"}</TableCell>
                            <TableCell>
                                <Input value={drafts[r.serial]?.sku ?? ""} placeholder="SKU" onChange={e => setDraft(r.serial, { sku: e.target.value })} />
                                {r.suggestedSku && <div className="mt-1 text-xs text-muted-foreground">Sugerido por el stock teórico</div>}
                            </TableCell>
                            <TableCell>
                                <Input value={drafts[r.serial]?.description ?? ""} placeholder="(se copia de otro artículo del SKU)" onChange={e => setDraft(r.serial, { description: e.target.value })} />
                            </TableCell>
                            <TableCell>
                                <Button size="sm" disabled={!drafts[r.serial]?.sku.trim() || saving !== null} onClick={() => save([r], r.serial)}>
                                    {saving === r.serial && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Dar de alta
                                </Button>
                            </TableCell>
                        </TableRow>
                    ))}
                    {!loading && visible.length === 0 && (
                        <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">No hay series fuera del maestro.</TableCell></TableRow>
                    )}
                </TableBody>
            </Table>
        </div>
    );
}
