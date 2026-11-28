"use client";

import { useCallback, useEffect, useState } from "react";
import PageHeader from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { useUser, useDoc, useMemoFirebase, useFirestore, doc } from "@/auth";
import type { User as AppUser } from "@/lib/data";
import { getDevices, setDeviceRevoked } from "@/lib/actions";

type Device = {
    id: string; name: string; userName: string | null; appVersion: string | null; masterGeneration: number | null;
    pendingScans: number | null; revoked: boolean; lastSeen: string | null;
};

const ago = (s: string | null) => {
    if (!s) return "nunca";
    const m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
    return m < 1 ? "recién" : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} d`;
};

export default function DevicesPage() {
    const { user } = useUser();
    const { toast } = useToast();
    const ref = useMemoFirebase(() => user ? doc(useFirestore(), "users", user.uid) : null, [user]);
    const { data: profile } = useDoc<AppUser>(ref);
    const [devices, setDevices] = useState<Device[]>([]);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async () => {
        if (!profile?.company) return;
        const r = await getDevices(profile.company);
        setDevices(r.data); setError(r.error);
    }, [profile?.company]);
    useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);

    const toggle = async (d: Device) => {
        const r = await setDeviceRevoked(d.id, !d.revoked);
        toast({ title: r.error ? "Error" : r.success, description: r.error, variant: r.error ? "destructive" : undefined });
        load();
    };

    return (
        <div className="grid flex-1 items-start gap-4 p-4 sm:px-6 sm:py-0 md:gap-8">
            <PageHeader title="Colectoras" description="Equipos con la APK: último contacto, versión y lecturas pendientes. Dar de baja un equipo le corta el acceso." />
            {error && <p className="text-destructive">{error}</p>}
            <Table>
                <TableHeader><TableRow>
                    <TableHead>Equipo</TableHead><TableHead>Usuario</TableHead><TableHead>Último contacto</TableHead>
                    <TableHead>Versión</TableHead><TableHead>Pendientes</TableHead><TableHead>Estado</TableHead><TableHead />
                </TableRow></TableHeader>
                <TableBody>
                    {devices.map(d => (
                        <TableRow key={d.id}>
                            <TableCell>{d.name}<div className="text-xs text-muted-foreground">{d.id.slice(0, 8)}</div></TableCell>
                            <TableCell>{d.userName ?? "-"}</TableCell>
                            <TableCell>{ago(d.lastSeen)}</TableCell>
                            <TableCell>{d.appVersion ?? "-"}</TableCell>
                            <TableCell>{d.pendingScans ?? "-"}</TableCell>
                            <TableCell><Badge variant={d.revoked ? "destructive" : "secondary"}>{d.revoked ? "De baja" : "Activo"}</Badge></TableCell>
                            <TableCell><Button size="sm" variant="outline" onClick={() => toggle(d)}>{d.revoked ? "Habilitar" : "Dar de baja"}</Button></TableCell>
                        </TableRow>
                    ))}
                    {devices.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Todavía no hay colectoras registradas.</TableCell></TableRow>}
                </TableBody>
            </Table>
        </div>
    );
}
