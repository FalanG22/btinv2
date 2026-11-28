
"use client";

import { useState } from "react";
import * as XLSX from "xlsx";
import { Button } from "@/components/ui/button";
import { Download, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

type SheetData = {
  sheetName: string;
  data: any[];
};

type ExportButtonProps = {
  data?: SheetData[] | any[]; // Accept array of objects for single sheet or SheetData[] for multiple
  /** Alternativa a `data`: se llama al hacer clic (para listados paginados en el servidor). */
  getData?: () => Promise<SheetData[] | any[]>;
  filename: string;
  disabled?: boolean;
};

export function ExportButton({ data: dataProp, getData, filename, disabled = false }: ExportButtonProps) {
  const [isExporting, setIsExporting] = useState(false);
  const { toast } = useToast();
  const hasStaticData = !!dataProp && !(Array.isArray(dataProp) && dataProp.length === 0);

  const handleExport = async () => {
    if (disabled || (!getData && !hasStaticData)) return;

    setIsExporting(true);

    try {
      const data = getData ? await getData() : dataProp;
      if (!data || (Array.isArray(data) && data.length === 0)) {
        toast({ variant: "destructive", title: "Nada que Exportar", description: "No había datos disponibles para generar el archivo." });
        return;
      }
      const workbook = XLSX.utils.book_new();

      if (Array.isArray(data) && (data.length === 0 || 'sheetName' in data[0])) {
         // Handle multiple sheets
        (data as SheetData[]).forEach(sheet => {
          if (sheet.data.length > 0) {
            const worksheet = XLSX.utils.json_to_sheet(sheet.data);
            XLSX.utils.book_append_sheet(workbook, worksheet, sheet.sheetName);
          }
        });
      } else if (Array.isArray(data)) {
        // Handle single sheet (original behavior)
        const worksheet = XLSX.utils.json_to_sheet(data);
        XLSX.utils.book_append_sheet(workbook, worksheet, "Datos");
      } else {
         throw new Error("Formato de datos no válido para exportación.");
      }

      if (workbook.SheetNames.length === 0) {
        toast({
          variant: "destructive",
          title: "Nada que Exportar",
          description: "No había datos disponibles para generar el archivo.",
        });
        setIsExporting(false);
        return;
      }
      
      XLSX.writeFile(workbook, `${filename}.xlsx`);
      
      toast({
        title: "Exportación Exitosa",
        description: `El archivo ${filename}.xlsx se ha descargado.`,
      });

    } catch (error: any) {
      console.error("Error exporting to XLSX:", error);
      toast({
        variant: "destructive",
        title: "Error de Exportación",
        description: error.message || "No se pudo generar el archivo XLSX.",
      });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <Button
      size="sm"
      variant="outline"
      className="gap-1"
      onClick={handleExport}
      disabled={disabled || isExporting || (!getData && !hasStaticData)}
    >
      {isExporting ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Download className="h-3.5 w-3.5" />
      )}
      <span className="hidden sm:inline">
        {isExporting ? "Exportando..." : "Exportar XLSX"}
      </span>
       <span className="inline sm:hidden">
        {isExporting ? "..." : "Exportar"}
      </span>
    </Button>
  );
}
