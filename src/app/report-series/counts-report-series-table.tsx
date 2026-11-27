
"use client";

import type { CountsReportSeriesItem } from "./page";
import { useCallback } from "react";
import { getSeriesAuditPage } from "@/lib/actions";
import { useServerPage } from "@/hooks/use-server-page";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { UserCheck, UserX, AlertTriangle, Search, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS_PER_PAGE = 15;

const CountCell = ({ scans }: { scans: { user: string; zone: string }[] }) => (
    <TableCell>
        {scans.length > 0 ? (
            <div className="flex flex-col gap-1">
                {scans.map((scan, index) => (
                    <div key={index} className="flex flex-col">
                        <Badge variant="secondary" className="gap-1.5 w-fit py-0 h-5">
                            <UserCheck className="h-3 w-3 text-green-600" />
                            <span className="text-[10px]">{scan.user}</span>
                        </Badge>
                        <span className="text-[9px] text-muted-foreground ml-1">{scan.zone}</span>
                    </div>
                ))}
            </div>
        ) : (
            <Badge variant="outline" className="text-muted-foreground h-5 py-0 text-[10px]">
                <UserX className="h-3 w-3 mr-1" /> N/A
            </Badge>
        )}
    </TableCell>
);

const StatusCell = ({ item }: { item: CountsReportSeriesItem }) => {
    if (item.C3.length > 0) {
        return <Badge className="bg-green-600 text-white hover:bg-green-700 text-[10px] h-5"><CheckCircle2 className="h-3 w-3 mr-1" /> Finalizado</Badge>;
    }
    if (item.C1.length === 1 && item.C2.length === 1 && item.C1[0].zone === item.C2[0].zone) {
        return <Badge className="bg-green-600 text-white hover:bg-green-700 text-[10px] h-5"><CheckCircle2 className="h-3 w-3 mr-1" /> Conciliado</Badge>;
    }
    if (item.C1.length > 0 && item.C2.length === 0) return <Badge variant="destructive" className="bg-red-500 text-[10px] h-5">Falta C2</Badge>;
    if (item.C1.length === 0 && item.C2.length > 0) return <Badge variant="destructive" className="bg-red-500 text-[10px] h-5">Falta C1</Badge>;
    if (item.C1.length === 1 && item.C2.length === 1 && item.C1[0].zone !== item.C2[0].zone) return <Badge className="bg-orange-500 text-white text-[10px] h-5">Requiere C3</Badge>;
    return <span className="text-xs text-muted-foreground">-</span>;
};

export function CountsReportSeriesTable({ company, filter }: { company: string; filter: string }) {
    // Búsqueda, filtro y paginación en el servidor: solo viaja la página visible.
    const fetchPage = useCallback(
        (q: { page: number; pageSize: number; search: string; filter?: string }) => getSeriesAuditPage(company, q),
        [company],
    );
    const { rows: paginatedData, total, page: currentPage, setPage: setCurrentPage, totalPages, search: searchTerm, setSearch: setSearchTerm, isLoading, error } =
        useServerPage<CountsReportSeriesItem>(fetchPage, { pageSize: ITEMS_PER_PAGE, filter });

    return (
        <Card>
            <CardHeader className="pb-3">
                <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
                    <CardTitle className="text-lg">Informe Auditoría de Series</CardTitle>
                    <div className="relative w-full sm:max-w-xs">
                        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                        <Input placeholder="Buscar serie o SKU..." className="pl-8 h-9" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
                    </div>
                </div>
            </CardHeader>
            <CardContent>
                <div className="overflow-x-auto">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead className="w-[180px]">Serie / SKU</TableHead>
                                <TableHead>Conteo 1</TableHead>
                                <TableHead>Conteo 2</TableHead>
                                <TableHead>Conteo 3</TableHead>
                                <TableHead className="text-center">Final</TableHead>
                                <TableHead>Estado</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {paginatedData.length > 0 ? paginatedData.map(item => {
                                const isVal = item.C3.length > 0 || (item.C1.length === 1 && item.C2.length === 1 && item.C1[0].zone === item.C2[0].zone);
                                return (
                                    <TableRow key={item.key}>
                                        <TableCell>
                                            <div className="font-bold text-xs">{item.serial}</div>
                                            <div className="text-[10px] text-muted-foreground">{item.sku}</div>
                                        </TableCell>
                                        <CountCell scans={item.C1} />
                                        <CountCell scans={item.C2} />
                                        <CountCell scans={item.C3} />
                                        <TableCell className="text-center">{isVal ? <Badge variant="secondary" className="h-5 py-0 px-2 bg-green-100 text-green-800">1</Badge> : '-'}</TableCell>
                                        <TableCell><StatusCell item={item} /></TableCell>
                                    </TableRow>
                                );
                            }) : <TableRow><TableCell colSpan={6} className={cn("h-24 text-center", error && "text-destructive")}>{error || (isLoading ? "Cargando..." : "Sin datos.")}</TableCell></TableRow>}
                        </TableBody>
                    </Table>
                </div>
            </CardContent>
            {totalPages > 1 && (
                <CardFooter className="flex items-center justify-between pt-3 border-t">
                    <span className="text-xs text-muted-foreground">Página {currentPage} de {totalPages} · {total.toLocaleString("es")} series</span>
                    <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => setCurrentPage(p => Math.max(1, p-1))} disabled={currentPage === 1}>Ant.</Button>
                        <Button variant="outline" size="sm" onClick={() => setCurrentPage(p => Math.min(totalPages, p+1))} disabled={currentPage === totalPages}>Sig.</Button>
                    </div>
                </CardFooter>
            )}
        </Card>
    );
}
