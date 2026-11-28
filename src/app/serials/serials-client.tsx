
"use client";

import { useState, useTransition, useEffect, useMemo, useCallback, useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { addSerialsBatch } from "@/lib/actions";
import type { Zone, Product } from "@/lib/data";
import { scanSchema } from "@/lib/schemas";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { getProductByCode } from "@/lib/idb";
import * as XLSX from "xlsx";
import { useUser } from "@/auth";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Combobox } from "@/components/ui/combobox";
import { Loader2, ScanLine, ArrowLeft, UploadCloud, Trash2, Trash, WifiOff, RefreshCw } from "lucide-react";
import { format } from 'date-fns';
import PageHeader from "@/components/page-header";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";


type SerialsClientProps = {
  zones: Zone[];
  resumeZoneId?: string | null;
  resumeCount?: number | null;
};

type Step = 'zone' | 'count' | 'scan';

type StagedSerial = {
    serial: string;
    scannedAt: string;
}

type SubmissionDetails = {
    zoneName: string;
    countNumber: number;
    quantity: number;
} | null;

const ITEMS_PER_PAGE = 15;

// Helper to play a sound
const playErrorSound = () => {
    if (typeof window === 'undefined') return;
    const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(440, audioContext.currentTime); // A4 pitch
    gainNode.gain.setValueAtTime(0.5, audioContext.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.5);

    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);
    
    oscillator.start(audioContext.currentTime);
    oscillator.stop(audioContext.currentTime + 0.5);
};

const validateCodeFromIndexedDB = async (code: string): Promise<{ product: Product | null }> => {
    try {
        const product = await getProductByCode(code);
        return { product };
    } catch (e) {
        console.error("Failed to read from IndexedDB", e);
        return { product: null };
    }
};


export default function SerialsClient({ zones, resumeZoneId, resumeCount }: SerialsClientProps) {
  const [isPending, startTransition] = useTransition();
  const [isFinalizing, startFinalizing] = useTransition();
  const { toast } = useToast();
  const [isClient, setIsClient] = useState(false);
  const { user } = useUser();
  const isMobile = useIsMobile();
  
  const [step, setStep] = useState<Step>('zone');
  const [selectedZone, setSelectedZone] = useState<Zone | null>(null);
  const [selectedCount, setSelectedCount] = useState<number | null>(null);
  const [stagedSerials, setStagedSerials] = useState<StagedSerial[]>([]);
  const [submissionDetails, setSubmissionDetails] = useState<SubmissionDetails>(null);
  const [lastAddedSerial, setLastAddedSerial] = useState<string | null>(null);
  const [showOfflineWarning, setShowOfflineWarning] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [zoneInput, setZoneInput] = useState('');
  const [currentPage, setCurrentPage] = useState(1);


  useEffect(() => {
    if (lastAddedSerial) {
      const timer = setTimeout(() => {
        setLastAddedSerial(null);
      }, 5000); // Duration of the animation
      return () => clearTimeout(timer);
    }
  }, [lastAddedSerial]);


  const getStorageKey = useCallback(() => {
    if (!selectedZone || !selectedCount) return null;
    return `stagedSerials_${selectedZone.id}_${selectedCount}`;
  }, [selectedZone, selectedCount]);

  useEffect(() => {
    setIsClient(true);
    if (resumeZoneId && resumeCount) {
        const zone = zones.find(z => z.id === resumeZoneId);
        if (zone) {
            setSelectedZone(zone);
            setSelectedCount(resumeCount);
            setStep('scan');
        }
    }
  }, [resumeZoneId, resumeCount, zones]);

  // QR Code Zone Scan Logic
  useEffect(() => {
    if (step === 'zone' && zoneInput) {
      const matchingZone = zones.find(z => z.name === zoneInput);
      if (matchingZone) {
        handleZoneSelect(matchingZone.id);
      }
    }
  }, [zoneInput, zones, step]);


  useEffect(() => {
    const key = getStorageKey();
    if (key) {
        const savedSerials = localStorage.getItem(key);
        if (savedSerials) {
            const parsed = JSON.parse(savedSerials);
            setStagedSerials(parsed);
            if (parsed.length > 0) {
                setShowOfflineWarning(true);
            }
        } else {
            setStagedSerials([]);
            setShowOfflineWarning(false);
        }
    }
  }, [step, selectedZone, selectedCount, getStorageKey]);
  
  const handleDeleteSingleStagedSerial = (serialToDelete: string) => {
    const updatedSerials = stagedSerials.filter(s => s.serial !== serialToDelete);
    setStagedSerials(updatedSerials);
    const key = getStorageKey();
    if (key) {
        localStorage.setItem(key, JSON.stringify(updatedSerials));
    }
    if (updatedSerials.length === 0) {
        setShowOfflineWarning(false);
    }
    toast({
        title: "Serie Eliminada",
        description: "El número de serie ha sido eliminado de la cola.",
    });
  };

  const downloadSessionXLSX = useCallback((serialsToExport: StagedSerial[]) => {
    if (!selectedZone || selectedCount === null || serialsToExport.length === 0) {
      return false;
    }

    const idCarga = `carga-series-${Date.now()}`;
    const fecha = new Date();
    
    const dataToExport = serialsToExport.map(item => ({
      idcarga: idCarga,
      conteo: selectedCount,
      zona: selectedZone.name,
      fecha: format(fecha, "dd/MM/yyyy HH:mm:ss"),
      serie: item.serial,
    }));
    
    try {
      const worksheet = XLSX.utils.json_to_sheet(dataToExport);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Escaneo Series");
      
      const filename = `Escaneo_Series_${selectedZone.name}_C${selectedCount}_${format(fecha, "yyyyMMddHHmm")}.xlsx`;
      
      XLSX.writeFile(workbook, filename);
      return true;

    } catch (error) {
      console.error("Error exporting to XLSX:", error);
      toast({
        variant: "destructive",
        title: "Error de Exportación",
        description: "No se pudo generar el archivo XLSX.",
      });
      return false;
    }
  }, [selectedZone, selectedCount, toast]);


 const handleFinalize = useCallback((silent = false) => {
    if (!user) {
      if (!silent) toast({ title: "Error de autenticación", description: "No se pudo verificar el usuario.", variant: "destructive" });
      return;
    }

    const storageKey = getStorageKey();
    if (!storageKey) {
        if (!silent) toast({ title: "Error", description: "No se pudo determinar la sesión actual.", variant: "destructive" });
        return;
    }

    const serialsToProcessJSON = localStorage.getItem(storageKey);
    const serialsToProcess: StagedSerial[] = serialsToProcessJSON ? JSON.parse(serialsToProcessJSON) : [];

    if (!selectedZone || selectedCount === null || serialsToProcess.length === 0) {
      if (!silent) toast({ title: "Sin series", description: "No hay números de serie para cargar.", variant: "destructive" });
      return;
    }

    startFinalizing(async () => {
      // --- Main Finalize Logic ---
      if (!silent) {
        const downloaded = downloadSessionXLSX(serialsToProcess);
        if (!downloaded) {
          return;
        }
      }

      if (isClient && !navigator.onLine) {
        if (!silent) {
          toast({
            title: "Modo Offline: Datos Guardados",
            description: "Tus escaneos están guardados en este dispositivo. Se subirán automáticamente cuando recuperes la conexión.",
            variant: "default",
            duration: 6000,
          });
        }
        setShowOfflineWarning(true);
        return;
      }

      try {
        const serialsToUpload = serialsToProcess.map(s => s.serial);
        const result = await addSerialsBatch(user.uid, serialsToUpload, selectedZone.id, selectedCount);

        if (result.error) {
          // Check for the specific conflict error
          const conflictMatch = result.error.match(/La serie "([^"]+)" ya fue escaneada por otra empresa/);
          if (conflictMatch) {
            const conflictingSerial = conflictMatch[1];
            toast({
              title: "Conflicto de Propiedad",
              description: result.error,
              variant: "destructive",
              duration: 10000,
              action: (
                <Button variant="secondary" size="sm" onClick={() => handleDeleteSingleStagedSerial(conflictingSerial)}>
                  Eliminar Serie de la Lista
                </Button>
              )
            });
          } else {
            toast({ title: "Error de carga", description: `${result.error}. Tus datos permanecen guardados localmente.`, variant: "destructive" });
          }
          setShowOfflineWarning(true);
        } else {
          setSubmissionDetails({
            zoneName: selectedZone?.name || 'Desconocida',
            countNumber: selectedCount || 0,
            quantity: serialsToProcess.length,
          });
          setShowOfflineWarning(false);
          localStorage.removeItem(storageKey);
        }
      } catch (error) {
        toast({ title: "Error de Conexión", description: "No se pudo contactar al servidor. Tus datos permanecen guardados localmente.", variant: "destructive" });
        setShowOfflineWarning(true);
      }
    });
  }, [user, selectedZone, selectedCount, getStorageKey, downloadSessionXLSX, isClient, toast, handleDeleteSingleStagedSerial]);


  useEffect(() => {
    const handleOnline = () => {
      const key = getStorageKey();
      if (key) {
        const savedScans = localStorage.getItem(key);
        if (savedScans) {
          const parsed = JSON.parse(savedScans);
          if (parsed.length > 0) {
             toast({
                title: "Conexión recuperada",
                description: `Subiendo ${parsed.length} series guardadas...`,
            });
            handleFinalize(true);
          }
        }
      }
    };

    window.addEventListener('online', handleOnline);
    return () => {
        window.removeEventListener('online', handleOnline);
    };
}, [getStorageKey, toast, handleFinalize]);


  const form = useForm<z.infer<typeof scanSchema>>({
    resolver: zodResolver(scanSchema),
    defaultValues: {
      ean: "",
      zoneId: "",
      countNumber: undefined,
    },
  });

  useEffect(() => {
    if (selectedZone) form.setValue("zoneId", selectedZone.id);
    if (selectedCount !== null) form.setValue("countNumber", selectedCount);
  }, [selectedZone, selectedCount, form]);

  const stageSerial = (serial: string) => {
      setStagedSerials(prev => {
          if (prev.some(s => s.serial === serial)) return prev;
          const updated = [{ serial, scannedAt: new Date().toISOString() }, ...prev];
          const key = getStorageKey();
          if (key) localStorage.setItem(key, JSON.stringify(updated));
          return updated;
      });
      setLastAddedSerial(serial);
  };

  const onSubmit = (values: z.infer<typeof scanSchema>) => {
    // Remove leading zeros from the serial number.
    const serial = values.ean.replace(/^0+/, "");
    startTransition(async () => {
      
      // 1. Check for duplicates locally
      if (stagedSerials.some(s => s.serial === serial)) {
          playErrorSound();
          toast({
              title: "Serie Duplicada",
              description: "Este número de serie ya ha sido escaneado en esta sesión.",
              variant: "destructive"
          });
          form.reset({ ean: "", zoneId: selectedZone?.id, countNumber: selectedCount ?? undefined });
          return;
      }
      
      // 2. Validate if Serial exists in master products and is the correct type from IndexedDB
      const { product } = await validateCodeFromIndexedDB(serial);
      if (!product) {
        playErrorSound();
        // Lo que está físicamente se cuenta igual: se puede registrar y un administrador la da de
        // alta después desde "Series fuera del Maestro".
        toast({
          title: "Serie fuera del maestro",
          description: `La serie "${serial}" no está en el maestro. Si está físicamente, registrala igual y queda para dar de alta.`,
          variant: "destructive",
          duration: 15000,
          action: <ToastAction altText="Registrar igual" onClick={() => stageSerial(serial)}>Registrar igual</ToastAction>,
        });
        form.reset({ ean: "", zoneId: selectedZone?.id, countNumber: selectedCount ?? undefined });
        return;
      }

      if (product.type !== 'serie') {
        playErrorSound();
        toast({
          title: "Tipo de Código Incorrecto",
          description: `El código "${serial}" es un EAN. Por favor, utilice la pantalla de 'Escanear EAN'.`,
          variant: "destructive",
        });
        form.reset({ ean: "", zoneId: selectedZone?.id, countNumber: selectedCount ?? undefined });
        return;
      }

      // 3. If valid, add to staged serials
      stageSerial(serial);

      form.reset({ ean: "", zoneId: selectedZone?.id, countNumber: selectedCount ?? undefined });
    });
  };

  const resetFlow = () => {
      setSelectedZone(null);
      setSelectedCount(null);
      setStagedSerials([]);
      form.reset({ ean: "", zoneId: "", countNumber: undefined });
      setSubmissionDetails(null);
      setShowOfflineWarning(false);
      setStep('zone');
      setZoneInput('');
  }
  
  const handleDeleteAllStagedSerials = () => {
      setStagedSerials([]);
      const key = getStorageKey();
      if (key) {
          localStorage.removeItem(key);
      }
      setShowOfflineWarning(false);
      toast({
          title: "Cola Vaciada",
          description: "Todas las series preparadas para esta sesión han sido eliminadas.",
      });
  };


  const handleZoneSelect = (zoneId: string) => {
    const zone = zones.find(z => z.id === zoneId);
    if (zone) {
      setSelectedZone(zone);
      setStep('count');
    }
  };

  const handleZoneEnter = () => {
    const matchingZone = zones.find(
      z => z.name.toLowerCase() === zoneInput.toLowerCase()
    );
    if (matchingZone) {
      handleZoneSelect(matchingZone.id);
    }
  };

  const handleCountSelect = (count: number) => {
    setSelectedCount(count);
    setStep('scan');
  };

  const handleBack = () => {
    if (step === 'scan') {
      setSelectedCount(null);
      form.reset({ ean: "", zoneId: selectedZone?.id, countNumber: undefined });
      setStep('count');
    } else if (step === 'count') {
      setSelectedZone(null);
       form.reset({ ean: "", zoneId: "", countNumber: undefined });
      setStep('zone');
      setZoneInput('');
    }
  };
  
  const zoneOptions = useMemo(() => 
      zones
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
          .map(zone => ({ label: zone.name, value: zone.id })),
  [zones]);

  const currentTitle = useMemo(() => {
    if (step === 'zone') return 'Escaneo de Series: Seleccionar Zona';
    if (step === 'count') return `Series - Zona: ${selectedZone?.name}`;
    if (step === 'scan') return `Series - Zona: ${selectedZone?.name} - Conteo ${selectedCount}`;
    return 'Escanear';
  }, [step, selectedZone, selectedCount]);

  const handleFocusInput = () => {
    if (inputRef.current) {
        inputRef.current.focus();
    }
  };

  const totalPages = Math.ceil(stagedSerials.length / ITEMS_PER_PAGE);
  const paginatedData = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    const end = start + ITEMS_PER_PAGE;
    return stagedSerials.slice(start, end);
  }, [stagedSerials, currentPage]);

  const handlePreviousPage = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentPage(prev => Math.max(prev - 1, 1));
  };

  const handleNextPage = (e: React.MouseEvent) => {
    e.stopPropagation();
    setCurrentPage(prev => Math.min(prev + 1, totalPages));
  };

  useEffect(() => {
    setCurrentPage(1);
  }, [stagedSerials]);


  return (
    <TooltipProvider>
    <div className="grid flex-1 items-start gap-4 lg:gap-8" onClick={handleFocusInput}>
      {step === 'scan' ? (
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
             <div className="bg-muted text-muted-foreground px-3 py-1.5 text-sm rounded-md">
                {currentTitle}
            </div>
            <div className="flex items-center gap-2">
                <Button onClick={() => handleFinalize()} disabled={isFinalizing || stagedSerials.length === 0}>
                    {isFinalizing ? <Loader2 className="mr-2 animate-spin" /> : <UploadCloud className="mr-2" />}
                    Finalizar y Subir ({stagedSerials.length})
                </Button>
                <AlertDialog>
                    <AlertDialogTrigger asChild>
                    <Button variant="destructive" size="icon" disabled={stagedSerials.length === 0}>
                            <Trash className="h-4 w-4" />
                            <span className="sr-only">Eliminar Todo</span>
                        </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>¿Estás absolutamente seguro?</AlertDialogTitle>
                            <AlertDialogDescription>
                                Esta acción no se puede deshacer. Se eliminarán permanentemente los {stagedSerials.length} números de serie preparados para esta sesión.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                            <AlertDialogAction onClick={handleDeleteAllStagedSerials} className="bg-destructive hover:bg-destructive/90">
                                Eliminar Todo
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
                <Button variant="outline" size="sm" onClick={handleBack}><ArrowLeft className="mr-2 h-4 w-4" />Volver</Button>
            </div>
        </div>
      ) : (
        <PageHeader title={currentTitle}>
            {step !== 'zone' && (
                <Button variant="outline" size="sm" onClick={handleBack}><ArrowLeft className="mr-2 h-4 w-4" />Volver</Button>
            )}
        </PageHeader>
      )}

      {step === 'zone' && (
        <Card>
          <CardHeader>
            <CardTitle>Seleccionar Zona de Escaneo</CardTitle>
            <CardDescription>Elige la zona donde escanearás los números de serie, o escanea el QR de la zona.</CardDescription>
          </CardHeader>
          <CardContent>
             <Combobox
                options={zoneOptions}
                onChange={handleZoneSelect}
                placeholder="Selecciona una zona"
                searchPlaceholder="Buscar o escanear zona..."
                emptyText="No se encontraron zonas."
              />
               <Input 
                type="text"
                value={zoneInput}
                onChange={(e) => setZoneInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleZoneEnter()}
                className="opacity-0 w-0 h-0 p-0 m-0 border-0"
                autoFocus
                inputMode="none"
              />
          </CardContent>
        </Card>
      )}

      {step === 'count' && (
        <Card>
          <CardHeader>
            <CardTitle>Seleccionar Número de Conteo</CardTitle>
            <CardDescription>Elige el número de conteo para esta sesión de escaneo.</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[1, 2, 3].map(num => (
              <Button key={num} onClick={() => handleCountSelect(num)} className="h-24 text-2xl">
                Conteo {num}
              </Button>
            ))}
          </CardContent>
        </Card>
      )}

      {step === 'scan' && (
        <div className="grid auto-rows-max items-start gap-4 lg:grid-cols-2 lg:gap-8">
          
           {showOfflineWarning && (
                <div className="lg:col-span-2">
                    <Alert variant="destructive" className="animate-pulse">
                        <WifiOff className="h-4 w-4" />
                        <AlertTitle>Modo Offline</AlertTitle>
                        <AlertDescription className="flex items-center gap-2">
                           <RefreshCw className="h-4 w-4" />
                           <span>Datos guardados localmente, pendientes de sincronización.</span>
                        </AlertDescription>
                    </Alert>
                </div>
            )}
          
          <div className={cn(isMobile && "absolute -top-[9999px] -left-[9999px]")}>
            <Card className="w-full">
                <CardContent className="pt-6">
                <Form {...form}>
                    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                    <FormField
                        control={form.control}
                        name="ean"
                        render={({ field: { ref, ...field } }) => (
                        <FormItem>
                            <FormLabel className="text-xs">Número de Serie</FormLabel>
                            <div className="flex items-start gap-2">
                            <FormControl>
                                <Input
                                    {...field}
                                    autoFocus
                                    ref={(e) => {
                                        ref(e);
                                        (inputRef as React.MutableRefObject<HTMLInputElement | null>).current = e;
                                    }}
                                    onBlur={handleFocusInput}
                                    inputMode="none"
                                />
                            </FormControl>
                            <Button type="submit" disabled={isPending} size="icon" className="shrink-0">
                                {isPending ? (
                                <Loader2 className="h-5 w-5 animate-spin" />
                                ) : (
                                <ScanLine className="h-5 w-5" />
                                )}
                                <span className="sr-only">Añadir Serie</span>
                            </Button>
                            </div>
                            <FormMessage />
                        </FormItem>
                        )}
                    />
                    <FormField control={form.control} name="zoneId" render={() => <FormItem />} />
                    <FormField control={form.control} name="countNumber" render={() => <FormItem />} />
                    </form>
                </Form>
                </CardContent>
            </Card>
           </div>

          <Card className={cn(isMobile && "lg:col-span-2")}>
             <CardHeader className="pt-4 pb-2">
                <CardTitle className="text-sm font-semibold">
                    Series Preparadas (Total: {stagedSerials.length})
                </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="py-2 text-xs">Número de Serie</TableHead>
                    <TableHead className="py-2 text-xs">Hora</TableHead>
                    <TableHead className="py-2 text-xs text-right">Acción</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedData.length > 0 ? (
                    paginatedData.map(item => (
                      <TableRow key={item.serial} className={cn(
                        lastAddedSerial === item.serial && "animate-flash-green"
                      )}>
                        <TableCell className="p-2 text-xs font-medium">{item.serial}</TableCell>
                        <TableCell className="p-2 text-xs">{isClient ? format(new Date(item.scannedAt), "HH:mm:ss") : '...'}</TableCell>
                        <TableCell className="p-2 text-xs text-right">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button variant="ghost" size="icon" onClick={() => handleDeleteSingleStagedSerial(item.serial)} className="h-7 w-7">
                                <Trash2 className="h-4 w-4 text-destructive" />
                                <span className="sr-only">Eliminar serie</span>
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p>Eliminar serie</p>
                            </TooltipContent>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center h-24">No hay series preparadas.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
            {totalPages > 1 && (
                <CardFooter className="flex items-center justify-between pt-4 border-t">
                    <div className="text-xs text-muted-foreground">
                        Página <strong>{currentPage}</strong> de <strong>{totalPages}</strong>
                    </div>
                    <div className="flex items-center gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handlePreviousPage}
                            disabled={currentPage === 1}
                        >
                            Anterior
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={handleNextPage}
                            disabled={currentPage === totalPages}
                        >
                            Siguiente
                        </Button>
                    </div>
                </CardFooter>
            )}
          </Card>
        </div>
      )}
    </div>

    <AlertDialog open={!!submissionDetails} onOpenChange={(open) => !open && resetFlow()}>
        <AlertDialogContent>
            <AlertDialogHeader>
            <AlertDialogTitle>Carga Exitosa</AlertDialogTitle>
            <AlertDialogDescription asChild>
                <div>
                  Los siguientes datos han sido cargados exitosamente:
                  <ul className="mt-2 list-disc list-inside">
                      <li><strong>Zona:</strong> {submissionDetails?.zoneName}</li>
                      <li><strong>Conteo:</strong> {submissionDetails?.countNumber}</li>
                      <li><strong>Total de Series:</strong> {submissionDetails?.quantity}</li>
                  </ul>
                </div>
            </AlertDialogDescription>
            </AlertDialogHeader>
             <AlertDialogFooter>
                <AlertDialogAction onClick={resetFlow}>Aceptar</AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
    </AlertDialog>
    </TooltipProvider>
  );
}
