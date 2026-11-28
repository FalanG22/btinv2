
"use client";

import { useMemo, Suspense, useState, useEffect } from "react";
import PageHeader from "@/components/page-header";
import { ScansTable } from "./scans-table";
import { ExportButton } from "@/components/export-button";
import { useUser, useFirestore, useDoc, useMemoFirebase } from "@/auth";
import { doc } from "@/auth";
import type { User as AppUser } from "@/lib/data";
import { format } from "date-fns";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getFlatEanScans } from "@/lib/actions";

export type FlatEanScan = {
    id: string;
    ean: string;
    sku: string;
    description: string;
    quantity: number;
    zoneName: string;
    countNumber: number;
    userName: string;
    userCompany: string;
    syncDate: any; // ISO string from server
};

function ScansContent() {
    const [flatEanScans, setFlatEanScans] = useState<FlatEanScan[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const { user } = useUser();
    const userProfileRef = useMemoFirebase(() => user ? doc(useFirestore(), 'users', user.uid) : null, [user]);
    const { data: userProfile, isLoading: isUserLoading } = useDoc<AppUser>(userProfileRef);

    useEffect(() => {
        if (userProfile?.company) {
            setIsLoading(true);
            getFlatEanScans(userProfile.company)
                .then(({ flatEanScans: data, error: fetchError }) => {
                    if (fetchError) {
                        setError(fetchError);
                    } else {
                        setFlatEanScans(data || []);
                    }
                    setIsLoading(false);
                });
        }
    }, [userProfile]);
    
    const dataToExport = useMemo(() => {
        return flatEanScans.map(item => ({
            "EAN": item.ean,
            "SKU": item.sku,
            "Descripción": item.description,
            "Cantidad": item.quantity,
            "Zona": item.zoneName,
            "Conteo": `C${item.countNumber}`,
            "Usuario": item.userName,
            "Fecha": item.syncDate ? format(new Date(item.syncDate), 'yyyy-MM-dd HH:mm:ss') : "N/A"
        }));
    }, [flatEanScans]);

    if (error) {
        return <p className="text-destructive">{error}</p>
    }

    return (
      <>
        <PageHeader
            title="Historial de Escaneos EAN"
            description="Ver y gestionar todos los artículos EAN escaneados."
        >
           <ExportButton data={dataToExport} filename="historial-escaneos-ean" disabled={isLoading || isUserLoading} />
        </PageHeader>
        <ScansTable data={flatEanScans || []} isLoading={isLoading || isUserLoading} />
      </>
    );
}

function ScansSkeleton() {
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
                    <Skeleton className="h-12 w-full" />
                </div>
            </CardContent>
        </Card>
    );
}

export default function ScansPage() {
    return (
        <div className="grid flex-1 items-start gap-4 lg:gap-8">
            <Suspense fallback={<ScansSkeleton />}>
                <ScansContent />
            </Suspense>
        </div>
    );
}
