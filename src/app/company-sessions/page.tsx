
"use client";

import { useMemo, Suspense, useState, useEffect, useCallback } from "react";
import PageHeader from "@/components/page-header";
import { CompanySessionsTable, type UnifiedCompanySession } from "./sessions-table";
import { useUser, useDoc, useMemoFirebase, useFirestore } from "@/auth";
import { doc } from "@/auth";
import type { User as AppUser } from "@/lib/data";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { useRouter } from "next/navigation";
import { getSessionsSummary } from "@/lib/actions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Terminal } from "lucide-react";


function SessionsSkeleton() {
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

function CompanySessionsContent() {
    const { user } = useUser();
    const firestore = useFirestore();
    const router = useRouter();

    const [summary, setSummary] = useState<any[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const userProfileRef = useMemoFirebase(() => user ? doc(firestore, 'users', user.uid) : null, [firestore, user]);
    const { data: userProfile, isLoading: isUserLoading } = useDoc<AppUser>(userProfileRef);

    useEffect(() => {
        if (!isUserLoading && userProfile && userProfile.role !== 'admin') {
            router.push('/dashboard');
        }
    }, [userProfile, isUserLoading, router]);

    useEffect(() => {
        if (userProfile?.company) {
            setIsLoading(true);
            setError(null);
            
            // Solo el resumen de cada sesión; el detalle se pide al abrir "Ver detalles".
            getSessionsSummary({ company: userProfile.company }).then(({ data, error }) => {
                if (error) setError(error);
                setSummary(data || []);
            }).catch(err => {
                setError(err.message);
            }).finally(() => {
                setIsLoading(false);
            });
        }
    }, [userProfile]);

    const sessionsData: UnifiedCompanySession[] = useMemo(() => {
        if (!userProfile) return [];

        const allSessions: UnifiedCompanySession[] = (summary || []).map((s: any) => ({
            id: s.type === 'ean' ? s.id : `series-${s.userId}-${s.zoneId}-${s.countNumber}`,
            type: s.type,
            userName: s.userName || "Desconocido",
            zoneName: s.zoneName || "Zona Desconocida",
            countNumber: s.countNumber,
            lastScanDate: new Date(s.lastScanDate),
            itemCount: s.itemCount,
            articleTypes: s.articleTypes,
            detailSource: s.type === 'ean'
                ? { type: 'ean', sessionId: s.id }
                : { type: 'serie', userId: s.userId, zoneId: s.zoneId, countNumber: s.countNumber },
        }));
        return allSessions.sort((a, b) => b.lastScanDate.getTime() - a.lastScanDate.getTime());

    }, [summary, userProfile]);

    if (userProfile && userProfile.role !== 'admin') {
        return <SessionsSkeleton />;
    }

    return (
        <>
            <PageHeader
                title="Sesiones de Escaneo de la Empresa"
                description="Supervisa y gestiona todas las sesiones de escaneo."
            />
             {error && (
                <Alert variant="destructive" className="mb-4">
                    <Terminal className="h-4 w-4" />
                    <AlertTitle>Error al Cargar Sesiones</AlertTitle>
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            )}
            {isLoading || isUserLoading ? <SessionsSkeleton /> : <CompanySessionsTable data={sessionsData} isLoading={isLoading} />}
        </>
    );
}

export default function CompanySessionsPage() {
    return (
        <div className="grid flex-1 items-start gap-4 lg:gap-8">
            <Suspense fallback={<SessionsSkeleton />}>
                <CompanySessionsContent />
            </Suspense>
        </div>
    );
}
