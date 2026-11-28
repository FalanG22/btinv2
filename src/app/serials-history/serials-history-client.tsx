"use client";

import { useCallback } from "react";
import PageHeader from "@/components/page-header";
import { SerialsHistoryTable, type FlatSerialScan } from "./serials-history-table";
import { ExportButton } from "@/components/export-button";
import { getSerialScansPage } from "@/lib/actions";
import { format } from "date-fns";

type SerialsHistoryClientProps = {
    company: string;
};

export function SerialsHistoryClient({ company }: SerialsHistoryClientProps) {
    // La tabla pagina en el servidor; la exportación pide todo recién al hacer clic.
    const getExportData = useCallback(async () => {
        const { rows, error } = await getSerialScansPage(company, { pageSize: 0 });
        if (error) throw new Error(error);
        return (rows as FlatSerialScan[]).map(item => ({
            "Numero de Serie": item.serial,
            "SKU": item.sku,
            "Descripción": item.description,
            "Conteo": `C${item.countNumber}`,
            "Zona": item.zoneName,
            "Usuario": item.userName,
            "Fecha": item.scannedAt ? format(new Date(item.scannedAt), 'yyyy-MM-dd HH:mm:ss') : "N/A"
        }));
    }, [company]);

    return (
        <>
            <PageHeader
                title="Historial de Escaneos de Series"
                description="Un registro detallado de cada número de serie escaneado."
            >
                <ExportButton getData={getExportData} filename="historial-series" />
            </PageHeader>
            <SerialsHistoryTable company={company} />
        </>
    );
}
