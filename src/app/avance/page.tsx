"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import PageHeader from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ExportButton } from "@/components/export-button";
import { useUser, useDoc, useMemoFirebase, useFirestore, doc } from "@/auth";
import type { User as AppUser } from "@/lib/data";
import { getInventoryProgress } from "@/lib/actions";
import { RefreshCw } from "lucide-react";

const STATUS: Record<string, { label: string; className: string }> = {
    sin_contar: { label: "Sin contar", className: "bg-gray-100 text-gray-700" },
    falta_c1: { label: "Falta C1", className: "bg-blue-100 text-blue-800" },
    falta_c2: { label: "Falta C2", className: "bg-blue-100 text-blue-800" },
    requiere_c3: { label: "C1 ≠ C2: requiere C3", className: "bg-red-100 text-red-800" },
    ok: { label: "Cerrada (C1 = C2)", className: "bg-green-100 text-green-800" },
    cerrada_c3: { label: "Cerrada con C3", className: "bg-green-100 text-green-800" },
};
const ORDER = ["requiere_c3", "falta_c2", "falta_c1", "sin_contar", "cerrada_c3", "ok"];

export default function ProgressPage() {
    const { user } = useUser();
    const ref = useMemoFirebase(() => user ? doc(useFirestore(), "users", user.uid) : null, [user]);
    const { data: profile } = useDoc<AppUser>(ref);
    const [data, setData] = useState<any | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [at, setAt] = useState<Date | null>(null);
    const [filter, setFilter] = useState("pendientes");
    const [search, setSearch] = useState("");

    const load = useCallback(async () => {
        if (!profile?.company) return;
        setLoading(true);
        const r = await getInventoryProgress(profile.company);
        setData(r.data); setError(r.error); setLoading(false); setAt(new Date());
    }, [profile?.company]);
    // Se actualiza solo cada minuto para seguir la jornada.
    useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t); }, [load]);

    const zones = useMemo(() => {
        const list: any[] = data?.zones ?? [];
        const s = search.trim().toLowerCase();
        return list
            .filter(z => filter === "todas" ? true : filter === "pendientes" ? !["ok", "cerrada_c3"].includes(z.status) : z.status === filter)
            .filter(z => !s || z.name.toLowerCase().includes(s))
            .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.name.localeCompare(b.name));
    }, [data, filter, search]);

    const pct = data?.totalZones ? Math.round((data.closedZones / data.totalZones) * 100) : 0;
    const counted = data?.totalZones ? Math.round((data.countedZones / data.totalZones) * 100) : 0;
    const maxHour = Math.max(1, ...((data?.byHour ?? []).map((h: any) => h.reads)));

    return (
        <div className="grid flex-1 items-start gap-4 p-4 sm:px-6 sm:py-0 md:gap-6">
            <PageHeader title="Avance del inventario" description="Estado de cada zona, productividad por persona y lecturas por hora. Se actualiza cada minuto.">
                {at && <span className="text-xs text-muted-foreground">Actualizado {format(at, "HH:mm")}</span>}
                <Button variant="outline" size="sm" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Actualizar</Button>
            </PageHeader>
            {error && <p className="text-destructive">{error}</p>}

            {data?.unknownSeries > 0 && (
                <Alert>
                    <AlertTitle>{data.unknownSeries} series leídas no están en el maestro</AlertTitle>
                    <AlertDescription>
                        No cuentan en los informes por SKU hasta darlas de alta. <Link href="/series-sin-maestro" className="underline">Revisarlas</Link>
                    </AlertDescription>
                </Alert>
            )}
            {data?.orphanZones > 0 && (
                <Alert variant="destructive">
                    <AlertTitle>Hay lecturas en {data.orphanZones} zonas que ya no existen</AlertTitle>
                    <AlertDescription>Se borraron zonas con lecturas cargadas: esas lecturas no aparecen en este tablero.</AlertDescription>
                </Alert>
            )}

            {data && (
                <div className="grid gap-4 grid-cols-2 md:grid-cols-4">
                    <Card><CardHeader className="pb-2"><CardDescription>Zonas cerradas</CardDescription>
                        <CardTitle className="text-2xl">{data.closedZones} / {data.totalZones}</CardTitle></CardHeader>
                        <CardContent><Progress value={pct} /><div className="mt-1 text-xs text-muted-foreground">{pct}% del total</div></CardContent></Card>
                    <Card><CardHeader className="pb-2"><CardDescription>Zonas con alguna lectura</CardDescription>
                        <CardTitle className="text-2xl">{data.countedZones}</CardTitle></CardHeader>
                        <CardContent><Progress value={counted} /><div className="mt-1 text-xs text-muted-foreground">{data.totals.sin_contar} sin contar</div></CardContent></Card>
                    <Card><CardHeader className="pb-2"><CardDescription>Requieren C3</CardDescription>
                        <CardTitle className="text-2xl text-red-700">{data.totals.requiere_c3}</CardTitle></CardHeader>
                        <CardContent className="text-xs text-muted-foreground">C1 y C2 no coinciden en al menos un código</CardContent></Card>
                    <Card><CardHeader className="pb-2"><CardDescription>Esperando segundo conteo</CardDescription>
                        <CardTitle className="text-2xl">{data.totals.falta_c2 + data.totals.falta_c1}</CardTitle></CardHeader>
                        <CardContent className="text-xs text-muted-foreground">Tienen un solo conteo</CardContent></Card>
                </div>
            )}

            <Card>
                <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="text-lg mr-auto">Zonas</CardTitle>
                        <Select value={filter} onValueChange={setFilter}>
                            <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="pendientes">Pendientes de cerrar</SelectItem>
                                <SelectItem value="requiere_c3">Requieren C3</SelectItem>
                                <SelectItem value="sin_contar">Sin contar</SelectItem>
                                <SelectItem value="falta_c2">Falta C2</SelectItem>
                                <SelectItem value="falta_c1">Falta C1</SelectItem>
                                <SelectItem value="ok">Cerradas (C1 = C2)</SelectItem>
                                <SelectItem value="cerrada_c3">Cerradas con C3</SelectItem>
                                <SelectItem value="todas">Todas</SelectItem>
                            </SelectContent>
                        </Select>
                        <Input className="w-40 h-9" placeholder="Buscar zona…" value={search} onChange={e => setSearch(e.target.value)} />
                        <ExportButton filename="avance-zonas" disabled={!data}
                            data={(data?.zones ?? []).map((z: any) => ({ Zona: z.name, Estado: STATUS[z.status]?.label ?? z.status, "Códigos con diferencia": z.differences, "Unidades C1": z.c1, "Unidades C2": z.c2, "Unidades C3": z.c3 }))} />
                    </div>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                    <Table>
                        <TableHeader><TableRow>
                            <TableHead>Zona</TableHead><TableHead>Estado</TableHead><TableHead className="text-right">Códigos con diferencia</TableHead>
                            <TableHead className="text-right">Unid. C1</TableHead><TableHead className="text-right">Unid. C2</TableHead><TableHead className="text-right">Unid. C3</TableHead>
                        </TableRow></TableHeader>
                        <TableBody>
                            {zones.slice(0, 1000).map(z => (
                                <TableRow key={z.id}>
                                    <TableCell className="font-medium">{z.name}</TableCell>
                                    <TableCell><Badge variant="secondary" className={STATUS[z.status]?.className}>{STATUS[z.status]?.label}</Badge></TableCell>
                                    <TableCell className="text-right">{z.differences || ""}</TableCell>
                                    <TableCell className="text-right">{z.c1 || ""}</TableCell>
                                    <TableCell className="text-right">{z.c2 || ""}</TableCell>
                                    <TableCell className="text-right">{z.c3 || ""}</TableCell>
                                </TableRow>
                            ))}
                            {zones.length === 0 && <TableRow><TableCell colSpan={6} className="h-20 text-center text-muted-foreground">{loading ? "Cargando…" : "No hay zonas para este filtro."}</TableCell></TableRow>}
                        </TableBody>
                    </Table>
                    {zones.length > 1000 && <p className="mt-2 text-xs text-muted-foreground">Se muestran 1000 de {zones.length} zonas. La exportación trae todas.</p>}
                </CardContent>
            </Card>

            <div className="grid gap-4 md:grid-cols-2">
                <Card>
                    <CardHeader className="pb-3"><CardTitle className="text-lg">Por persona y conteo</CardTitle></CardHeader>
                    <CardContent className="overflow-x-auto">
                        <Table>
                            <TableHeader><TableRow>
                                <TableHead>Usuario</TableHead><TableHead>Conteo</TableHead><TableHead className="text-right">Lecturas</TableHead>
                                <TableHead className="text-right">Unidades</TableHead><TableHead className="text-right">Zonas</TableHead><TableHead>Última</TableHead>
                            </TableRow></TableHeader>
                            <TableBody>
                                {(data?.byUser ?? []).map((u: any) => (
                                    <TableRow key={`${u.userName}-${u.countNumber}`}>
                                        <TableCell>{u.userName}</TableCell><TableCell>C{u.countNumber}</TableCell>
                                        <TableCell className="text-right">{u.reads.toLocaleString("es")}</TableCell>
                                        <TableCell className="text-right">{u.units.toLocaleString("es")}</TableCell>
                                        <TableCell className="text-right">{u.zones}</TableCell>
                                        <TableCell className="text-xs">{u.lastAt ? format(new Date(u.lastAt), "dd/MM HH:mm") : "-"}</TableCell>
                                    </TableRow>
                                ))}
                                {!data?.byUser?.length && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Sin lecturas.</TableCell></TableRow>}
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader className="pb-3"><CardTitle className="text-lg">Lecturas por hora (últimas 24 h)</CardTitle>
                        <CardDescription>EAN por hora de envío, series por hora de lectura.</CardDescription></CardHeader>
                    <CardContent className="space-y-1">
                        {(data?.byHour ?? []).map((h: any) => (
                            <div key={h.hour} className="flex items-center gap-2 text-sm">
                                <span className="w-24 shrink-0 text-muted-foreground">{h.hour.slice(8, 10)}/{h.hour.slice(5, 7)} {h.hour.slice(11)}</span>
                                <div className="h-3 rounded bg-primary" style={{ width: `${Math.max(2, (h.reads / maxHour) * 100)}%` }} />
                                <span className="shrink-0">{h.reads.toLocaleString("es")}</span>
                            </div>
                        ))}
                        {!data?.byHour?.length && <p className="text-sm text-muted-foreground">Sin lecturas en las últimas 24 horas.</p>}
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
