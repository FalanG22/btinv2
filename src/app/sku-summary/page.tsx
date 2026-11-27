
"use client";

import { useMemo, Suspense, useState, useEffect } from "react";
import PageHeader from "@/components/page-header";
import { type SkuSummaryItem } from "@/lib/data";
import { SkuSummaryTable } from "./sku-summary-table";
import { ExportButton } from "@/components/export-button";
import { useUser, useFirestore, useDoc, useMemoFirebase } from "@/auth";
import { doc } from "@/auth";
import type { User as AppUser } from "@/lib/data";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getSkuSummaryData } from "@/lib/actions";

// Helper internal formatting for export
const formatVal = (val: any) => {
    const n = Number(String(val).replace(',', '.'));
    return isNaN(n) ? 0 : Number(n.toFixed(2));
};

function SkuSummaryContent() {
    const { user } = useUser();
    const [summaryData, setSummaryData] = useState<SkuSummaryItem[]>([]);
    const [isLoading, setIsLoading] = useState(true);

    const userProfileRef = useMemoFirebase(() => user ? doc(useFirestore(), 'users', user.uid) : null, [user]);
    const { data: userProfile } = useDoc<AppUser>(userProfileRef);
    
    useEffect(() => {
        if (userProfile?.company) {
            setIsLoading(true);
            getSkuSummaryData(userProfile.company)
                .then(data => setSummaryData(data))
                .finally(() => setIsLoading(false));
        }
    }, [userProfile]);
    
    const dataToExport = useMemo(() => {
        return summaryData.map(item => ({
            "SKU": item.sku,
            "Descripción": item.description,
            "Tipo": item.isSerial ? 'Serie' : 'EAN',
            "Conteo 1": formatVal(item.count1),
            "Conteo 2": formatVal(item.count2),
            "Conteo 3": formatVal(item.count3),
            "Conteo Final": formatVal(item.finalCount),
        }));
    }, [summaryData]);

    return (
        <>
            <PageHeader
                title="Resumen por SKU/EAN"
                description="Cantidades totales escaneadas para cada SKU en los diferentes conteos de tu empresa."
            >
                <ExportButton data={dataToExport} filename="resumen-por-sku" disabled={isLoading}/>
            </PageHeader>
            <SkuSummaryTable data={summaryData} />
        </>
    );
}

function SkuSummarySkeleton() {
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


export default function SkuSummaryPage() {
    return (
        <div className="grid flex-1 items-start gap-4 lg:gap-8">
            <Suspense fallback={<SkuSummarySkeleton />}>
                <SkuSummaryContent />
            </Suspense>
        </div>
    );
}
