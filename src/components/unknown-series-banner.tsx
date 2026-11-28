"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { getUnknownSeriesCount } from "@/lib/actions";

/** Aviso para administradores: hay series leídas que no están en el maestro y hay que darlas de alta. */
export function UnknownSeriesBanner({ company }: { company?: string | null }) {
    const [count, setCount] = useState(0);
    useEffect(() => {
        if (!company) return;
        let alive = true;
        const tick = () => getUnknownSeriesCount(company).then(n => { if (alive) setCount(n); });
        tick();
        const t = setInterval(tick, 120_000);
        return () => { alive = false; clearInterval(t); };
    }, [company]);
    if (!count) return null;
    return (
        <Link href="/series-sin-maestro" className="flex items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 hover:bg-amber-100">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <span><b>{count} {count === 1 ? "serie leída no está" : "series leídas no están"} en el maestro.</b> Tocá acá para agregarlas con su SKU y que cuenten en los informes.</span>
        </Link>
    );
}
