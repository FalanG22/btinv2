

"use client";

import { useMemo, Suspense, useEffect, useState, useCallback } from "react";
import PageHeader from "@/components/page-header";
import { useUser } from "@/auth";
import type { Zone } from "@/lib/data";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { MyHistoryTable, type UnifiedSession, type ScanDetail } from "./my-history-table";
import { getAllZones } from "@/lib/idb";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { getSessionsSummary } from "@/lib/actions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Terminal } from "lucide-react";


// This function scans localStorage for any keys matching the pattern for staged scans.
const getPendingSessionsFromLocalStorage = (localZones: Zone[]): UnifiedSession[] => {
    if (typeof window === 'undefined') return [];

    const pendingSessions: Record<string, UnifiedSession> = {};
    const eanRegex = /^stagedScans_([\w-]+)_(\d)$/;
    const seriesRegex = /^stagedSerials_([\w-]+)_(\d)$/;
    const zoneMap = new Map(localZones.map(z => [z.id, z.name]));

    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;

        const eanMatch = key.match(eanRegex);
        const seriesMatch = key.match(seriesRegex);
        
        try {
            const items = JSON.parse(localStorage.getItem(key)!);
            if (!items || items.length === 0) continue;

            let sessionId: string | null = null;
            let sessionData: Partial<UnifiedSession> = {};
            const zoneId = eanMatch?.[1] || seriesMatch?.[1];
            const countNumberStr = eanMatch?.[2] || seriesMatch?.[2];

            if (!zoneId || !countNumberStr) continue;

            const countNumber = parseInt(countNumberStr, 10);

            if (eanMatch) {
                sessionId = `local-ean-${zoneId}-${countNumber}`;

                const grouped = items.reduce((acc: Record<string, ScanDetail>, scan: any) => {
                    if (!acc[scan.ean]) acc[scan.ean] = { code: scan.ean, quantity: 0 };
                    acc[scan.ean].quantity++;
                    return acc;
                }, {});

                const details = Object.values(grouped);
                
                sessionData = {
                    type: 'ean',
                    itemCount: details.reduce((sum, item) => sum + item.quantity, 0),
                    details: details,
                    lastScanDate: new Date(Math.max(...items.map((i: any) => new Date(i.scannedAt).getTime()))),
                };

            } else if (seriesMatch) {
                sessionId = `local-serie-${zoneId}-${countNumber}`;
                
                const details = items.map((item: any) => ({ code: item.serial, quantity: 1 }));

                sessionData = {
                    type: 'serie',
                    itemCount: items.length,
                    details: details,
                    lastScanDate: new Date(Math.max(...items.map((i: any) => new Date(i.scannedAt).getTime()))),
                };
            }

            if (sessionId && !pendingSessions[sessionId]) {
                 pendingSessions[sessionId] = {
                    ...sessionData,
                    id: sessionId,
                    zoneId: zoneId,
                    zoneName: zoneMap.get(zoneId) || "Zona Desconocida",
                    countNumber: countNumber,
                    status: 'pending',
                } as UnifiedSession;
            }

        } catch (e) {
            console.error(`Error parsing localStorage item ${key}:`, e);
        }
    }
    return Object.values(pendingSessions);
};

type FilterValue = "all" | "synced" | "pending";

type HistoryErrorState = {
    message: string;
    eanDebug?: any;
    seriesDebug?: any;
} | null;

function MyHistoryContent() {
    const { user, isUserLoading } = useUser();
    const [localZones, setLocalZones] = useState<Zone[]>([]);
    const [localPendingSessions, setLocalPendingSessions] = useState<UnifiedSession[]>([]);
    const [filter, setFilter] = useState<FilterValue>("all");
    
    const [summary, setSummary] = useState<any[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<HistoryErrorState>(null);

    const [debugInfo, setDebugInfo] = useState<any>(null);

    useEffect(() => {
        getAllZones().then(zones => {
            setLocalZones(zones);
            setLocalPendingSessions(getPendingSessionsFromLocalStorage(zones));
        });
    }, []);
    
    useEffect(() => {
        if (user && !isUserLoading) {
            setIsLoading(true);
            setError(null);
            
            // Solo el resumen de cada sesión; el detalle se pide al abrir "Ver".
            getSessionsSummary({ userId: user.uid }).then(({ data, error }) => {
                if (error) setError({ message: error });
                setSummary(data || []);
            }).catch(error => {
                console.error("Error fetching history:", error);
                setError({ message: error.message });
            }).finally(() => {
                setIsLoading(false);
            });
        } else if (!isUserLoading) {
            setIsLoading(false);
        }
    }, [user, isUserLoading]);

    const handleDeletePending = useCallback((sessionId: string) => {
        setLocalPendingSessions(prev => prev.filter(s => s.id !== sessionId));
    }, []);

    const unifiedHistory = useMemo((): UnifiedSession[] => {
        if (!user) return localPendingSessions;

        const syncedSessions: Record<string, UnifiedSession> = {};

        for (const s of summary || []) {
            const id = s.type === 'ean' ? s.id : `serie-${s.userId}-${s.zoneId}-${s.countNumber}`;
            syncedSessions[id] = {
                id,
                zoneId: s.zoneId || 'unknown',
                zoneName: s.zoneName || "Zona Desconocida",
                countNumber: s.countNumber,
                type: s.type,
                itemCount: s.itemCount,
                lastScanDate: new Date(s.lastScanDate),
                status: 'synced',
                detailSource: s.type === 'ean'
                    ? { type: 'ean', sessionId: s.id }
                    : { type: 'serie', userId: s.userId, zoneId: s.zoneId, countNumber: s.countNumber },
            };
        }

        const allSessions = [...Object.values(syncedSessions), ...localPendingSessions];
        
        // This ensures that if a pending session exists for a combination, it's shown instead of the synced one.
        const finalSessions = allSessions.reduce((acc, session) => {
            const key = `${session.zoneId}-${session.countNumber}-${session.type}`;
            if (!acc[key] || session.status === 'pending') {
                acc[key] = session;
            }
            return acc;
        }, {} as Record<string, UnifiedSession>);


        return Object.values(finalSessions).sort((a, b) => b.lastScanDate.getTime() - a.lastScanDate.getTime());

    }, [user, summary, localPendingSessions]);

    const filteredHistory = useMemo(() => {
        if (filter === 'all') return unifiedHistory;
        return unifiedHistory.filter(session => session.status === filter);
    }, [unifiedHistory, filter]);


    return (
        <div className="grid flex-1 items-start gap-4 lg:gap-8">
            <PageHeader
                title="Mi Historial de Sesiones"
                description="Un registro de tus sesiones de escaneo, sincronizadas y pendientes."
            />
            <div className="flex items-center space-x-6 pb-4">
                <Label>Filtrar por estado:</Label>
                <RadioGroup defaultValue="all" onValueChange={(value) => setFilter(value as FilterValue)} className="flex items-center space-x-4">
                    <div className="flex items-center space-x-2">
                        <RadioGroupItem value="all" id="all" />
                        <Label htmlFor="all" className="font-normal">Todos</Label>
                    </div>
                    <div className="flex items-center space-x-2">
                        <RadioGroupItem value="pending" id="pending" />
                        <Label htmlFor="pending" className="font-normal">Pendientes</Label>
                    </div>
                    <div className="flex items-center space-x-2">
                        <RadioGroupItem value="synced" id="synced" />
                        <Label htmlFor="synced" className="font-normal">Sincronizados</Label>
                    </div>
                </RadioGroup>
            </div>
            
            {error && (
                <Alert variant="destructive">
                    <Terminal className="h-4 w-4" />
                    <AlertTitle>Error al Cargar el Historial</AlertTitle>
                    <AlertDescription>
                        <p>{error.message}</p>
                        {error.eanDebug && <pre className="mt-2 text-xs bg-black/20 p-2 rounded">EAN Debug: {JSON.stringify(error.eanDebug, null, 2)}</pre>}
                        {error.seriesDebug && <pre className="mt-2 text-xs bg-black/20 p-2 rounded">Series Debug: {JSON.stringify(error.seriesDebug, null, 2)}</pre>}
                    </AlertDescription>
                </Alert>
            )}

            <MyHistoryTable data={filteredHistory} isLoading={isLoading || isUserLoading} onDeletePending={handleDeletePending}/>
        </div>
    );
}


function MyHistorySkeleton() {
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

export default function MyHistoryPage() {
    return (
         <Suspense fallback={<MyHistorySkeleton />}>
            <MyHistoryContent />
        </Suspense>
    );
}
