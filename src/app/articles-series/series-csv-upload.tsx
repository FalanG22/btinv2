
"use client";

import { useRef, useState } from "react";
import Papa from "papaparse";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Upload, Loader2 } from "lucide-react";
import { addSeriesProductsFromCsvChunk, refreshProductsInLocalStorage } from "@/lib/actions";
import { type Product } from "@/lib/data";
import { saveProducts } from "@/lib/idb";
import { useUser } from "@/auth";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";


type CsvProduct = { 
    code: string;
    sku: string;
    description: string;
};

const CHUNK_SIZE = 500; // Process 500 records at a time
const MAX_CONCURRENT_UPLOADS = 6; // Number of chunks to upload in parallel

export function SeriesCsvUpload() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [totalRecords, setTotalRecords] = useState(0);
  const [importedCount, setImportedCount] = useState(0);
  const { toast } = useToast();
  const { user } = useUser();

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !user) {
      return;
    }

    setTotalRecords(0);
    setImportedCount(0);
    setProgress(0);
    setIsProcessing(true);
    
    const allChunks: CsvProduct[][] = [];

    Papa.parse<CsvProduct>(file, {
        worker: true,
        header: true,
        skipEmptyLines: true,
        chunkSize: CHUNK_SIZE,
        chunk: (results) => {
            if (results.data.length > 0) {
                allChunks.push(results.data);
            }
        },
        complete: async () => {
            if (allChunks.length === 0) {
                toast({ title: "Archivo Vacío", description: "El archivo CSV no contiene registros válidos."});
                setIsProcessing(false);
                return;
            }

            const allRecordsCount = allChunks.reduce((acc, chunk) => acc + chunk.length, 0);
            setTotalRecords(allRecordsCount);
            
            const promises: (() => Promise<void>)[] = [];

            for (const chunk of allChunks) {
                if (chunk.length > 0) {
                    promises.push(async () => {
                        const result = await addSeriesProductsFromCsvChunk(chunk, user.uid);
                        if (result.error) {
                            throw new Error(result.error);
                        }
                        // Update progress based on actual chunk size
                        setImportedCount(prev => prev + chunk.length);
                        setProgress(prev => prev + (chunk.length / allRecordsCount) * 100);
                    });
                }
            }

            try {
                // Concurrency Pool Executor
                const pool = new Set<Promise<void>>();
                for (const promiseFn of promises) {
                    const promise = promiseFn();
                    pool.add(promise);
                    promise.then(() => pool.delete(promise));
                    if (pool.size >= MAX_CONCURRENT_UPLOADS) {
                        await Promise.race(pool);
                    }
                }
                await Promise.all(pool);

                toast({
                    title: "Importación Completa",
                    description: `${allRecordsCount.toLocaleString()} registros de series importados con éxito.`,
                });
                
                // Refresh IndexedDB only once at the end
                const refreshResult = await refreshProductsInLocalStorage();
                if (refreshResult.data) {
                    await saveProducts(refreshResult.data as Product[]);
                    toast({
                        title: "Maestro Local Actualizado",
                        description: "La lista de productos en el navegador se ha actualizado.",
                    });
                }
            } catch (error: any) {
                toast({
                    variant: "destructive",
                    title: "Error de Importación",
                    description: `La importación se detuvo. ${error.message}`,
                });
            } finally {
                setIsProcessing(false);
            }
        },
        error: (error: any) => {
            setIsProcessing(false);
            toast({
                variant: "destructive",
                title: "Error al Leer el Archivo",
                description: error.message,
            });
        }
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
        disabled={isProcessing}
      />
      <Button size="sm" className="gap-1 bg-green-600 hover:bg-green-700 text-white" onClick={handleClick} disabled={isProcessing}>
        {isProcessing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
            <Upload className="h-3.5 w-3.5" />
        )}
        {isProcessing ? "Importando..." : "Subir CSV de Series"}
      </Button>
      <Dialog open={isProcessing}>
        <DialogContent onInteractOutside={(e) => e.preventDefault()} className="max-w-sm">
            <DialogHeader>
                <DialogTitle>Importando Registros de Series</DialogTitle>
                <DialogDescription>
                    Por favor, espera mientras se procesa el archivo. No cierres esta ventana.
                </DialogDescription>
            </DialogHeader>
            <div className="py-4 space-y-4">
                <Progress value={progress} />
                <p className="text-center text-sm text-muted-foreground">
                   {`Importando ${importedCount.toLocaleString()} de ${totalRecords.toLocaleString()} registros...`}
                </p>
            </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
