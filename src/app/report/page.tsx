
"use client";

import { useMemo, useState, Suspense, useEffect } from "react";
import PageHeader from "@/components/page-header";
import { CountsReportTable } from "./counts-report-table";
import { ExportButton } from "@/components/export-button";
import { useUser, useDoc, useMemoFirebase, useFirestore } from "@/auth";
import type { User as AppUser } from "@/lib/data";
import { doc } from "@/auth";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardHeader, CardContent } from "@/components/ui/card";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { getCountsReportData } from "@/lib/actions";
import type { CountsReportItem } from "@/lib/actions.d";

type FilterValue = 'all' | 'missing_c1' | 'missing_c2' | 'needs_c3';

function ReportContent() {
    const { user } = useUser();
    const [filter, setFilter] = useState<FilterValue>('all');
    const [reportData, setReportData] = useState<CountsReportItem[]>([]);
    const [isLoading, setIsLoading] = useState(true);

    const userProfileRef = useMemoFirebase(() => user ? doc(useFirestore(), 'users', user.uid) : null, [user]);
    const { data: userProfile } = useDoc<AppUser>(userProfileRef);

    useEffect(() => {
        if (userProfile?.company) {
            setIsLoading(true);
            getCountsReportData(userProfile.company).then(data => {
                setReportData(data);
            }).finally(() => setIsLoading(false));
        }
    }, [userProfile]);

     const filteredReportData = useMemo(() => {
        if (filter === 'all') return reportData;
        
        return reportData.filter(item => {
            const hasC1 = item.qty_c1 > 0;
            const hasC2 = item.qty_c2 > 0;

            if (filter === 'missing_c1') {
                return !hasC1 && hasC2;
            }
            if (filter === 'missing_c2') {
                return hasC1 && !hasC2;
            }
            if (filter === 'needs_c3') {
                return hasC1 && hasC2 && item.qty_c1 !== item.qty_c2;
            }
            return true;
        });
    }, [reportData, filter]);
    
    const dataToExport = useMemo(() => {
        return filteredReportData.map(item => {
            const hasC1 = item.qty_c1 > 0;
            const hasC2 = item.qty_c2 > 0;
            const hasC3 = item.qty_c3 > 0;
            const difference = hasC1 && hasC2 ? item.qty_c1 - item.qty_c2 : 0;
            const finalCount = hasC3 ? item.qty_c3 : (difference === 0 && hasC1 && hasC2 ? item.qty_c1 : null);
            
            return {
                "EAN": item.ean,
                "SKU": item.sku,
                "Descripción": item.description,
                "Zona": item.zoneName,
                "Conteo 1": item.qty_c1,
                "Conteo 2": item.qty_c2,
                "Conteo 3": item.qty_c3,
                "Diferencia": difference,
                "Conteo Final": finalCount !== null ? finalCount : "",
            };
        });
    }, [filteredReportData]);

    return (
        <>
            <PageHeader
                title="Informe de Auditoría de Conteos EAN"
                description="Comparativo de cantidades por artículo en cada zona."
            >
                 <ExportButton data={dataToExport} filename="informe-conteos-ean" disabled={isLoading} />
            </PageHeader>
             <div className="flex items-center space-x-6 pb-4">
                <Label>Filtrar por estado:</Label>
                <RadioGroup defaultValue="all" onValueChange={(value) => setFilter(value as FilterValue)} className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="flex items-center space-x-2">
                        <RadioGroupItem value="all" id="all" />
                        <Label htmlFor="all" className="font-normal">Todos</Label>
                    </div>
                     <div className="flex items-center space-x-2">
                        <RadioGroupItem value="missing_c1" id="missing_c1" />
                        <Label htmlFor="missing_c1" className="font-normal">Falta Conteo 1</Label>
                    </div>
                    <div className="flex items-center space-x-2">
                        <RadioGroupItem value="missing_c2" id="missing_c2" />
                        <Label htmlFor="missing_c2" className="font-normal">Falta Conteo 2</Label>
                    </div>
                    <div className="flex items-center space-x-2">
                        <RadioGroupItem value="needs_c3" id="needs_c3" />
                        <Label htmlFor="needs_c3" className="font-normal">Requiere Conteo 3</Label>
                    </div>
                </RadioGroup>
            </div>
            {isLoading ? <ReportSkeleton /> : <CountsReportTable data={filteredReportData} />}
        </>
    );
}

function ReportSkeleton() {
    return (
        <Card>
            <CardHeader>
                <Skeleton className="h-8 w-1/3" />
                <Skeleton className="h-4 w-2/3" />
            </CardHeader>
            <CardContent>
                <div className="space-y-2">
                   <Skeleton className="h-12 w-full" />
                   <Skeleton className="h-12 w-full" />
                   <Skeleton className="h-12 w-full" />
                </div>
            </CardContent>
        </Card>
    );
}

export default function ReportPage() {
    return (
        <div className="grid flex-1 items-start gap-4 lg:gap-8">
            <Suspense fallback={<ReportSkeleton />}>
                <ReportContent />
            </Suspense>
        </div>
    );
}
