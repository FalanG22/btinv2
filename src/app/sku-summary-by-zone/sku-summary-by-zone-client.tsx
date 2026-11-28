
"use client";

import type { SkuSummaryItem } from "@/lib/data";
import { useState, useMemo, useEffect } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Search, ScanLine, Hash } from "lucide-react";
import { Combobox } from "@/components/ui/combobox";
import PageHeader from "@/components/page-header";
import { ExportButton } from "@/components/export-button";
import type { Zone } from "@/lib/data";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type SkuSummaryByZoneClientProps = {
    initialData: SkuSummaryItem[];
    zones: Zone[];
    isLoading: boolean;
}

const ITEMS_PER_PAGE = 15;

const formatNumber = (num: any): number => {
    if (num === null || num === undefined) return 0;
    const n = typeof num === 'number' ? num : Number(String(num).replace(',', '.'));
    return isNaN(n) ? 0 : parseFloat(n.toFixed(2));
}

export function SkuSummaryByZoneClient({ initialData, zones, isLoading }: SkuSummaryByZoneClientProps) {
    const [searchTerm, setSearchTerm] = useState("");
    const [typeFilter, setTypeFilter] = useState("all");
    const [statusFilter, setStatusFilter] = useState("all");
    const [currentPage, setCurrentPage] = useState(1);
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const currentZoneId = searchParams.get('zoneId') ?? 'all';

    useEffect(() => { setCurrentPage(1); }, [searchTerm, typeFilter, statusFilter, currentZoneId]);

    const filteredData = useMemo(() => {
        const s = searchTerm.toLowerCase();
        return initialData.filter(i => {
            const matchesSearch = i.sku.toLowerCase().includes(s) || i.description.toLowerCase().includes(s);
            const matchesType = typeFilter === 'all' || (typeFilter === 'ean' && !i.isSerial) || (typeFilter === 'serie' && i.isSerial);
            if (!matchesSearch || !matchesType) return false;
            if (statusFilter === 'all') return true;
            const h1 = formatNumber(i.count1) > 0;
            const h2 = formatNumber(i.count2) > 0;
            if (statusFilter === 'missing_c1') return !h1 && h2;
            if (statusFilter === 'missing_c2') return h1 && !h2;
            if (statusFilter === 'needs_c3') return h1 && h2 && formatNumber(i.count1) !== formatNumber(i.count2);
            return true;
        });
    }, [initialData, searchTerm, typeFilter, statusFilter]);

    const dataToExport = useMemo(() => filteredData.map(i => ({
        "SKU": i.sku, "Descripción": i.description, "Tipo": i.isSerial ? 'Serie' : 'EAN',
        "C1": formatNumber(i.count1), "C2": formatNumber(i.count2), "C3": formatNumber(i.count3), "Final": formatNumber(i.finalCount)
    })), [filteredData]);

    const totalPages = Math.ceil(filteredData.length / ITEMS_PER_PAGE);
    const paginatedData = useMemo(() => {
        const start = (currentPage - 1) * ITEMS_PER_PAGE;
        return filteredData.slice(start, start + ITEMS_PER_PAGE);
    }, [filteredData, currentPage]);

    const zoneOptions = useMemo(() => [
        { label: "Todas las Zonas", value: "all" },
        ...zones.sort((a,b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map(z => ({ label: z.name, value: z.id }))
    ], [zones]);

    const currentZoneName = zones.find(z => z.id === currentZoneId)?.name || "Todas las Zonas";

    return (
        <>
            <PageHeader title="Resumen SKU y Zona" description={`Filtrado por: ${currentZoneName}`}>
                <ExportButton data={dataToExport} filename={`resumen-sku-zona-${currentZoneName}`} disabled={isLoading}/>
            </PageHeader>
            <Card>
                <CardHeader className="pb-3">
                    <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
                        <CardTitle className="text-lg">Resultados por SKU</CardTitle>
                        <div className="flex flex-col md:flex-row gap-2">
                            <Input placeholder="Buscar SKU..." className="h-9 w-full sm:w-48" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
                            <Combobox value={currentZoneId} onChange={v => {
                                const p = new URLSearchParams(searchParams);
                                v === 'all' ? p.delete('zoneId') : p.set('zoneId', v);
                                router.push(`${pathname}?${p.toString()}`);
                            }} options={zoneOptions} className="h-9 w-full sm:w-48" />
                        </div>
                    </div>
                </CardHeader>
                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>SKU / Descripción</TableHead>
                                <TableHead>Tipo</TableHead>
                                <TableHead className="text-center">C1</TableHead>
                                <TableHead className="text-center">C2</TableHead>
                                <TableHead className="text-center" title="Por zona: el conteo 3 si se hizo, o el valor de C1/C2 cuando coincidieron y no hizo falta un tercer conteo">C3</TableHead>
                                <TableHead className="text-center">Final</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {isLoading ? Array.from({length: 5}).map((_,i) => (
                                <TableRow key={i}><TableCell><Skeleton className="h-4 w-24" /><Skeleton className="h-3 w-32 mt-1" /></TableCell><TableCell><Skeleton className="h-5 w-12" /></TableCell><TableCell colSpan={4}><Skeleton className="h-4 w-full" /></TableCell></TableRow>
                            )) : paginatedData.map(i => (
                                <TableRow key={`${i.sku}-${i.isSerial}`}>
                                    <TableCell><div className="font-bold text-xs">{i.sku}</div><div className="text-[10px] text-muted-foreground">{i.description}</div></TableCell>
                                    <TableCell>{i.isSerial ? <Badge variant="outline" className="text-[10px] h-5 py-0 px-2 text-violet-700 bg-violet-50">Serie</Badge> : <Badge variant="outline" className="text-[10px] h-5 py-0 px-2 text-blue-700 bg-blue-50">EAN</Badge>}</TableCell>
                                    <TableCell className="text-center text-xs">{formatNumber(i.count1) || '-'}</TableCell>
                                    <TableCell className="text-center text-xs">{formatNumber(i.count2) || '-'}</TableCell>
                                    <TableCell className="text-center text-xs">{formatNumber(i.count3) || '-'}</TableCell>
                                    <TableCell className="text-center"><Badge variant="secondary" className="bg-green-100 text-green-900 text-xs h-5 py-0 px-2">{formatNumber(i.finalCount)}</Badge></TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </CardContent>
                {totalPages > 1 && (
                    <CardFooter className="flex justify-between pt-3 border-t">
                        <span className="text-xs text-muted-foreground">Página {currentPage} de {totalPages}</span>
                        <div className="flex gap-2">
                            <Button variant="outline" size="sm" onClick={() => setCurrentPage(p => Math.max(1, p-1))} disabled={currentPage === 1}>Ant.</Button>
                            <Button variant="outline" size="sm" onClick={() => setCurrentPage(p => Math.min(totalPages, p+1))} disabled={currentPage === totalPages}>Sig.</Button>
                        </div>
                    </CardFooter>
                )}
            </Card>
        </>
    );
}
