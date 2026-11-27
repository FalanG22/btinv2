"use client";

import { useEffect, useState } from "react";
import { TableCell, TableRow } from "@/components/ui/table";
import { getSessionDetails } from "@/lib/actions";

export type SessionDetail = { code: string; quantity: number; description?: string; sku?: string };

/** De dónde sacar el detalle de una sesión sincronizada (se pide al abrir el diálogo). */
export type SessionDetailSource = {
    type: "ean" | "serie";
    sessionId?: string;
    userId?: string;
    zoneId?: string | null;
    countNumber?: number;
};

/**
 * Filas del detalle de una sesión. Si ya vienen `details` (sesiones pendientes locales)
 * las muestra; si no, las pide al servidor cuando se monta (al abrir el diálogo).
 */
export function SessionDetailRows({
    type,
    details,
    source,
    codeClassName,
}: {
    type: "ean" | "serie";
    details?: SessionDetail[];
    source?: SessionDetailSource;
    codeClassName?: string;
}) {
    const [loaded, setLoaded] = useState<SessionDetail[] | null>(details ?? null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (details || !source) return;
        let active = true;
        getSessionDetails(source).then((r) => {
            if (!active) return;
            if (r.error) setError(r.error);
            setLoaded(r.data);
        });
        return () => { active = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const cols = type === "ean" ? 2 : 1;
    if (error) {
        return <TableRow><TableCell colSpan={cols} className="text-destructive">{error}</TableCell></TableRow>;
    }
    if (!loaded) {
        return <TableRow><TableCell colSpan={cols} className="text-muted-foreground">Cargando detalle...</TableCell></TableRow>;
    }
    if (loaded.length === 0) {
        return <TableRow><TableCell colSpan={cols} className="text-muted-foreground">Sin artículos.</TableCell></TableRow>;
    }
    return (
        <>
            {loaded.map((detail, i) => (
                <TableRow key={`${detail.code}-${i}`}>
                    <TableCell className={codeClassName}>{detail.code}</TableCell>
                    {type === "ean" && <TableCell className="text-right">{detail.quantity}</TableCell>}
                </TableRow>
            ))}
        </>
    );
}
