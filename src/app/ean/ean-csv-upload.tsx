
"use client";

import { useRef, useTransition } from "react";
import Papa from "papaparse";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Upload, Loader2 } from "lucide-react";
import { addEanProductsFromCsv, refreshProductsInLocalStorage } from "@/lib/actions";
import type { Product } from "@/lib/data";
import { saveProducts } from "@/lib/idb";
import { useUser } from "@/auth";

type CsvProduct = { 
    code: string;
    sku: string;
    desc: string;
};

export function EanCsvUpload() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isPending, startTransition] = useTransition();
  const { toast } = useToast();
  const { user } = useUser();

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !user) {
      return;
    }

    startTransition(() => {
        Papa.parse<CsvProduct>(file, {
            header: true,
            skipEmptyLines: true,
            complete: async (results) => {
                const products: Omit<Product, 'type' | 'ownerId'>[] = results.data.map(item => ({
                    code: item.code,
                    sku: item.sku,
                    description: item.desc,
                }));
                
                const result = await addEanProductsFromCsv(products, user.uid);

                if (result.error) {
                    toast({
                        variant: "destructive",
                        title: "Error al Importar CSV",
                        description: result.error,
                    });
                } else {
                    toast({
                        title: "Importación Exitosa",
                        description: result.success,
                    });
                    // Refresh IndexedDB with the new products list
                    const refreshResult = await refreshProductsInLocalStorage();
                    if (refreshResult.data) {
                        try {
                           await saveProducts(refreshResult.data as Product[]);
                           toast({
                                title: "Maestro Actualizado",
                                description: "La lista de productos en el navegador ha sido actualizada.",
                            });
                        } catch(e) {
                             toast({
                                title: "Error de Base de Datos Local",
                                description: "No se pudo actualizar la base de datos en el navegador.",
                                variant: "destructive"
                            });
                        }
                    }
                }
            },
            error: (error) => {
                toast({
                    variant: "destructive",
                    title: "Error al leer el archivo",
                    description: error.message,
                });
            },
        });
    });

    if (event.target) {
        event.target.value = "";
    }
  };

  const handleClick = () => {
    inputRef.current?.click();
  };

  return (
    <>
      <input
        type="file"
        ref={inputRef}
        onChange={handleFileChange}
        className="hidden"
        accept=".csv"
        disabled={isPending}
      />
      <Button size="sm" className="gap-1 bg-green-600 hover:bg-green-700 text-white" onClick={handleClick} disabled={isPending}>
        {isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
            <Upload className="h-3.5 w-3.5" />
        )}
        {isPending ? "Importando..." : "Subir CSV de EANs"}
      </Button>
    </>
  );
}
