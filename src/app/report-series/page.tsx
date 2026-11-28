
"use client";

import { useState, Suspense, useCallback } from "react";
import PageHeader from "@/components/page-header";
import { CountsReportSeriesTable } from "./counts-report-series-table";
import { ExportButton } from "@/components/export-button";
import { useUser, useFirestore, useMemoFirebase, useDoc } from "@/auth";
import { doc } from "@/auth";
import type { User as AppUser } from "@/lib/data";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardHeader, CardContent } from "@/components/ui/card";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { getSeriesAuditPage } from "@/lib/actions";

export type CountsReportSeriesItem = {
    key: string;
    serial: string;
    sku?: string;
    C1: { user: string; zone: string }[];
    C2: { user: string; zone: string }[];
    C3: { user: string; zone: string }[];
};

type FilterValue = 'all' | 'missing_c1' | 'missing_c2' | 'needs_c3';

function ReportSeriesContent() {
    const { user } = useUser();
    const [filter, setFilter] = useState<FilterValue>('all');
    const userProfileRef = useMemoFirebase(() => user ? doc(useFirestore(), 'users', user.uid) : null, [user]);
    const { data: userProfile } = useDoc<AppUser>(userProfileRef);
    const company = userProfile?.company;

    // El filtro y la paginación se resuelven en el servidor; la exportación pide todo
    // (con el filtro elegido) recién al hacer clic.
    const getExportData = useCallback(async () => {
        if (!company) return [];
        const { rows, error } = await getSeriesAuditPage(company, { pageSize: 0, filter });
        if (error) throw new Error(error);
        return (rows as CountsReportSeriesItem[]).map(i => {
            const isVal = i.C3.length > 0 || (i.C1.length === 1 && i.C2.length === 1 && i.C1[0].zone === i.C2[0].zone);
            return {
                'Número de Serie': i.serial,
                'SKU': i.sku || 'N/A',
                'C1 - Usuario': i.C1[0]?.user || '',
                'C1 - Zona': i.C1[0]?.zone || '',
                'C2 - Usuario': i.C2[0]?.user || '',
                'C2 - Zona': i.C2[0]?.zone || '',
                'C3 - Usuario': i.C3[0]?.user || '',
                'C3 - Zona': i.C3[0]?.zone || '',
                'Conteo Final': isVal ? 1 : 0
            };
        });
    }, [company, filter]);

    return (
        <>
            <PageHeader title="Informe Auditoría de Series" description="Auditoría granular de cada número de serie.">
                 <ExportButton getData={getExportData} filename="informe-series-auditoria" disabled={!company} />
            </PageHeader>
            <div className="flex items-center space-x-6 pb-4 overflow-x-auto">
                <Label className="shrink-0">Filtrar por:</Label>
                <RadioGroup defaultValue="all" onValueChange={v => setFilter(v as FilterValue)} className="flex items-center gap-4">
                    <div className="flex items-center space-x-1"><RadioGroupItem value="all" id="all" /><Label htmlFor="all">Todos</Label></div>
                    <div className="flex items-center space-x-1"><RadioGroupItem value="missing_c1" id="mc1" /><Label htmlFor="missing_c1">Falta C1</Label></div>
                    <div className="flex items-center space-x-1"><RadioGroupItem value="missing_c2" id="mc2" /><Label htmlFor="missing_c2">Falta C2</Label></div>
                    <div className="flex items-center space-x-1"><RadioGroupItem value="needs_c3" id="nc3" /><Label htmlFor="needs_c3">Diferencias</Label></div>
                </RadioGroup>
            </div>
            {!company ? (
                <Card><CardHeader><Skeleton className="h-8 w-1/3" /></CardHeader><CardContent><div className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div></CardContent></Card>
            ) : <CountsReportSeriesTable company={company} filter={filter} />}
        </>
    );
}

export default function ReportSeriesPage() {
    return <div className="grid flex-1 items-start gap-4 lg:gap-8"><Suspense fallback={<Skeleton className="h-96 w-full" />}><ReportSeriesContent /></Suspense></div>;
}
