"use client";

import { Suspense, useEffect, useState } from "react";
import PageHeader from "@/components/page-header";
import { ZoneSummaryTable } from "./zone-summary-table";
import { ExportButton } from "@/components/export-button";
import { useUser, useFirestore, useDoc, useMemoFirebase } from "@/auth";
import type { User as AppUser } from "@/lib/data";
import { doc } from "@/auth";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getZoneSummaryData } from "@/lib/actions";

export type ZoneSummaryItem = {
    zoneName: string;
    count1: number;
    count2: number;
    count3: number;
    total: number;
};

function ZoneSummaryContent() {
    const { user } = useUser();
    const [summaryData, setSummaryData] = useState<ZoneSummaryItem[]>([]);
    const [isLoading, setIsLoading] = useState(true);

    const userProfileRef = useMemoFirebase(() => user ? doc(useFirestore(), 'users', user.uid) : null, [user]);
    const { data: userProfile } = useDoc<AppUser>(userProfileRef);

    useEffect(() => {
        if (userProfile?.company) {
            setIsLoading(true);
            getZoneSummaryData(userProfile.company)
                .then(data => setSummaryData(data))
                .finally(() => setIsLoading(false));
        }
    }, [userProfile]);

    return (
        <>
            <PageHeader
                title="Resumen por Zona (EAN)"
                description="Cantidades totales escaneadas para cada zona en los diferentes conteos."
            >
                <ExportButton data={summaryData} filename="resumen-por-zona-ean" disabled={isLoading}/>
            </PageHeader>
            <ZoneSummaryTable data={summaryData} />
        </>
    );
}

function ZoneSummarySkeleton() {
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


export default function ZoneSummaryPage() {
    return (
        <div className="grid flex-1 items-start gap-4 lg:gap-8">
            <Suspense fallback={<ZoneSummarySkeleton />}>
                <ZoneSummaryContent />
            </Suspense>
        </div>
    );
}
