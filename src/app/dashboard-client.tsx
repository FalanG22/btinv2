"use client";

import { useState, useTransition, useEffect, useMemo, useCallback, useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { addScansBatch } from "@/lib/actions";
import type { Zone, Product } from "@/lib/data";
import { scanSchema } from "@/lib/schemas";
import { useToast } from "@/hooks/use-toast";
import { getProductByCode } from "@/lib/idb";
import * as XLSX from "xlsx";
import { useUser } from "@/auth";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Combobox } from "@/components/ui/combobox";
import { Loader2, ScanLine, ArrowLeft, UploadCloud, Trash2, Trash, Minus } from "lucide-react";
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
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";


type DashboardClientProps = {
  zones: Zone[];
  resumeZoneId?: string | null;
  resumeCount?: number | null;
};

type Step = 'zone' | 'count' | 'scan';

// This now represents the grouped view in the UI
type GroupedScan = {
    ean: string;
    sku: string;
    description: string;
    quantity: number;
    lastScannedAt: string;
}

// This represents the raw scan saved to localStorage
type RawScan = {
  ean: string;
  scannedAt: string;
}

type SubmissionDetails = {
    zoneName: string;
    countNumber: number;
    uniqueEanCount: number;
    totalScanCount: number;
} | null;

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


export default function DashboardClient({ zones, resumeZoneId, resumeCount }: DashboardClientProps) {
  const [isPending, startTransition] = useTransition();
  const [isFinalizing, startFinalizing] = useTransition();
  const { toast } = useToast();
  const [isClient, setIsClient] = useState(false);
  const { user } = useUser();
  
  const [step, setStep] = useState<Step>('zone');
  const [selectedZone, setSelectedZone] = useState<Zone | null>(null);
  const [selectedCount, setSelectedCount] = useState<number | null>(null);
  const [stagedScans, setStagedScans] = useState<RawScan[]>([]); // Use RawScan for staging
  const [submissionDetails, setSubmissionDetails] = useState<SubmissionDetails>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [zoneInput, setZoneInput] = useState('');

  const getStorageKey = useCallback(() => {
    if (!selectedZone || !selectedCount) return null;
    return `stagedScans_${selectedZone.id}_${selectedCount}`;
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
      const savedScans = localStorage.getItem(key);
      if (savedScans) {
        setStagedScans(JSON.parse(savedScans));
      } else {
        setStagedScans([]);
      }
    }
  }, [step, selectedZone, selectedCount, getStorageKey]);

  // Effect for online/offline sync
  useEffect(() => {
    const handleOnline = () => {
      const key = getStorageKey();
      if (key) {
        const savedScans = localStorage.getItem(key);
        if (savedScans) {
          const parsedScans = JSON.parse(savedScans);
          if (parsedScans.length > 0) {
            toast({
              title: "Conexión recuperada",
              description: `Subiendo ${parsedScans.length} escaneos guardados...`,
            });
            handleFinalize(true); // silent = true
          }
        }
      }
    };

    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getStorageKey]);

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

  const onSubmit = (values: z.infer<typeof scanSchema>) => {
    startTransition(async () => {
      // 1. Validate if EAN exists and is the correct type from IndexedDB
      const { product } = await validateCodeFromIndexedDB(values.ean);

      if (!product) {
        playErrorSound();
        toast({
          title: "Código no Encontrado",
          description: `El código "${values.ean}" no existe en el maestro de artículos. Intente actualizar el maestro.`,
          variant: "destructive",
        });
        form.reset({ ean: "", zoneId: selectedZone?.id, countNumber: selectedCount ?? undefined });
        return;
      }
      
      if (product.type === 'serie') {
        playErrorSound();
        toast({
          title: "Tipo de Código Incorrecto",
          description: `El código "${values.ean}" es una Serie. Por favor, utilice la pantalla de 'Escanear Series'.`,
          variant: "destructive",
        });
        form.reset({ ean: "", zoneId: selectedZone?.id, countNumber: selectedCount ?? undefined });
        return;
      }

      // 2. If valid, add to staged scans
      const newScan: RawScan = {
          ean: values.ean,
          scannedAt: new Date().toISOString(),
      };
      const updatedScans = [...stagedScans, newScan];
      setStagedScans(updatedScans);

      const key = getStorageKey();
      if(key) {
          localStorage.setItem(key, JSON.stringify(updatedScans));
      }

      toast({
        title: "Escaneo añadido",
        description: `EAN ${values.ean} preparado para la carga.`,
      });
      form.reset({ ean: "", zoneId: selectedZone?.id, countNumber: selectedCount });
    });
  };

  const groupedStagedScans: GroupedScan[] = useMemo(() => {
    const grouping = stagedScans.reduce((acc, scan) => {
        const existing = acc.get(scan.ean);
        if (existing) {
            existing.quantity++;
            existing.lastScannedAt = scan.scannedAt;
        } else {
            acc.set(scan.ean, {
                ean: scan.ean,
                sku: 'Loading...', 
                description: 'Loading...',
                quantity: 1,
                lastScannedAt: scan.scannedAt
            });
        }
        return acc;
    }, new Map<string, GroupedScan>());

    return Array.from(grouping.values()).sort((a,b) => new Date(b.lastScannedAt).getTime() - new Date(a.lastScannedAt).getTime());
  }, [stagedScans]);

  const [detailedGroupedScans, setDetailedGroupedScans] = useState<GroupedScan[]>([]);

  useEffect(() => {
    const fetchDetails = async () => {
        const promises = groupedStagedScans.map(async (scan) => {
            const product = await getProductByCode(scan.ean);
            return {
                ...scan,
                sku: product?.sku || 'N/A',
                description: product?.description || 'Desconocido'
            };
        });
        const results = await Promise.all(promises);
        setDetailedGroupedScans(results);
    };

    if (groupedStagedScans.length > 0) {
        fetchDetails();
    } else {
        setDetailedGroupedScans([]);
    }
  }, [groupedStagedScans]);


  const resetFlow = () => {
      setSelectedZone(null);
      setSelectedCount(null);
      setStagedScans([]);
      form.reset({ ean: "", zoneId: "", countNumber: undefined });
      setSubmissionDetails(null);
      setStep('zone');
      setZoneInput('');
  }

  const downloadSessionXLSX = (scansToExport: GroupedScan[]) => {
    if (!selectedZone || selectedCount === null || scansToExport.length === 0) {
      return false;
    }

    const idCarga = `carga-ean-${Date.now()}`;
    const fecha = new Date();
    
    const dataToExport = scansToExport.map(item => ({
      idcarga: idCarga,
      conteo: selectedCount,
      zona: selectedZone.name,
      fecha: format(fecha, "dd/MM/yyyy HH:mm:ss"),
      ean: item.ean,
      sku: item.sku,
      descripcion: item.description,
      cantidad: item.quantity,
    }));
    
    try {
      const worksheet = XLSX.utils.json_to_sheet(dataToExport);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Escaneo EAN");
      
      const filename = `Escaneo_EAN_${selectedZone.name}_C${selectedCount}_${format(fecha, "yyyyMMddHHmm")}.xlsx`;
      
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
  }

  const handleFinalize = (silent = false) => {
    if (!user) {
        toast({ title: "Error de autenticación", description: "No se pudo verificar el usuario.", variant: "destructive" });
        return;
    }
    if (detailedGroupedScans.length === 0) {
        if (!silent) {
            toast({ title: "Sin escaneos", description: "No hay escaneos para cargar.", variant: "destructive" });
        }
        return;
    }

    startFinalizing(async () => {
        // Step 1: Always download the XLSX file first, unless in silent (auto-sync) mode.
        if (!silent) {
            const downloaded = downloadSessionXLSX(detailedGroupedScans);
            if (!downloaded) {
                // If download fails, stop the process. This prevents data loss if the user's primary goal is the file.
                return;
            }
        }
        
        // Step 2: Check for connectivity.
        if (isClient && !navigator.onLine) {
            if (!silent) {
                toast({
                    title: "Modo Offline: Datos Guardados",
                    description: "Tus escaneos están guardados en este dispositivo. Se subirán automáticamente cuando recuperes la conexión.",
                    variant: "default",
                    duration: 6000,
                });
            }
            // Do not proceed to upload, data remains in localStorage.
            return;
        }

        // Step 3: Try to upload data to the server.
        try {
            const result = await addScansBatch(
                user.uid, 
                detailedGroupedScans, 
                selectedZone!.id, 
                selectedZone!.name,
                selectedCount!
            );

            if (result.error) {
                 toast({ title: "Error de carga", description: `${result.error}. Tus datos permanecen guardados localmente.`, variant: "destructive" });
            } else {
                 // Step 4: On successful upload, show success and clear state.
                setSubmissionDetails({
                    zoneName: selectedZone?.name || 'Desconocida',
                    countNumber: selectedCount || 0,
                    uniqueEanCount: detailedGroupedScans.length,
                    totalScanCount: stagedScans.length,
                });
                const key = getStorageKey();
                if (key) {
                    localStorage.removeItem(key);
                }
            }
        } catch (error) {
             toast({ title: "Error de Conexión", description: "No se pudo contactar al servidor. Tus datos permanecen guardados localmente.", variant: "destructive" });
        }
    });
  }
  
  const handleDecrementStagedScan = (eanToDecrement: string) => {
    const updatedScans = [...stagedScans];
    const lastIndex = updatedScans.map(s => s.ean).lastIndexOf(eanToDecrement);
    
    if (lastIndex > -1) {
        updatedScans.splice(lastIndex, 1);
        setStagedScans(updatedScans);
        const key = getStorageKey();
        if (key) {
            localStorage.setItem(key, JSON.stringify(updatedScans));
        }
        toast({
            title: "Cantidad reducida",
            description: `Se ha reducido en uno la cantidad para el EAN ${eanToDecrement}.`,
        });
    }
  };

  const handleDeleteStagedScan = (eanToDelete: string) => {
    const updatedScans = stagedScans.filter((scan) => scan.ean !== eanToDelete);
    setStagedScans(updatedScans);
    const key = getStorageKey();
    if (key) {
        localStorage.setItem(key, JSON.stringify(updatedScans));
    }
    toast({
        title: "Escaneos eliminados",
        description: `Todos los escaneos para el EAN ${eanToDelete} han sido eliminados de la cola.`,
    });
  };
  
  const handleDeleteAllStagedScans = () => {
      const key = getStorageKey();
      if (key) {
          localStorage.removeItem(key);
      }
      setStagedScans([]);
      toast({
          title: "Cola vaciada",
          description: "Todos los escaneos preparados para esta sesión han sido eliminados.",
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
    if (step === 'zone') return 'Escaneo EAN: Seleccionar Zona';
    if (step === 'count') return `EAN - Zona: ${selectedZone?.name}`;
    if (step === 'scan') return `EAN - Zona: ${selectedZone?.name} - Conteo ${selectedCount}`;
    return 'Escanear';
  }, [step, selectedZone, selectedCount]);

  const handleFocusInput = () => {
    if (inputRef.current) {
        inputRef.current.focus();
    }
  };

  return (
    <TooltipProvider>
    <div className="grid flex-1 items-start gap-4 lg:gap-8" onClick={handleFocusInput}>
      
      {step === 'scan' ? (
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
             <div className="bg-muted text-muted-foreground px-3 py-1.5 text-sm rounded-md">
                {currentTitle}
            </div>
            <div className="flex items-center gap-2">
                <Button onClick={() => handleFinalize()} disabled={isFinalizing || stagedScans.length === 0}>
                    {isFinalizing ? <Loader2 className="mr-2 animate-spin" /> : <UploadCloud className="mr-2" />}
                    Finalizar y Subir ({stagedScans.length})
                </Button>
                <AlertDialog>
                    <AlertDialogTrigger asChild>
                        <Button variant="destructive" size="icon" disabled={stagedScans.length === 0}>
                            <Trash className="h-4 w-4" />
                            <span className="sr-only">Eliminar Todo</span>
                        </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>¿Estás absolutamente seguro?</AlertDialogTitle>
                            <AlertDialogDescription>
                                Esta acción no se puede deshacer. Se eliminarán permanentemente los {stagedScans.length} escaneos preparados para esta sesión.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                            <AlertDialogAction onClick={handleDeleteAllStagedScans} className="bg-destructive hover:bg-destructive/90">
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
            <CardDescription>Elige la zona donde escanearás los artículos, o escanea el QR de la zona.</CardDescription>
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
                onChange={e => setZoneInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleZoneEnter()}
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
          <Card className="w-full">
            <CardContent className="pt-6">
              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                  <FormField
                    control={form.control}
                    name="ean"
                    render={({ field: { ref, ...field } }) => (
                      <FormItem>
                        <FormLabel className="text-xs">EAN / Código de Barras</FormLabel>
                        <div className="flex items-start gap-2">
                           <FormControl>
                            <Input
                                placeholder="ej., 8412345678901"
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
                            <span className="sr-only">Añadir Código</span>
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

          <Card>
            <CardHeader className="pt-4 pb-2">
              <CardTitle className="text-sm font-semibold">Escaneos Preparados</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="py-2 text-xs">EAN</TableHead>
                    <TableHead className="py-2 text-xs">Hora (último)</TableHead>
                    <TableHead className="py-2 text-xs text-center">Cantidad</TableHead>
                    <TableHead className="py-2 text-xs text-right">Acción</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detailedGroupedScans.length > 0 ? (
                    detailedGroupedScans.map((scan) => (
                      <TableRow key={scan.ean}>
                        <TableCell className="p-2 text-xs font-medium">{scan.ean}</TableCell>
                        <TableCell className="p-2 text-xs">{isClient ? format(new Date(scan.lastScannedAt), "HH:mm:ss") : '...'}</TableCell>
                        <TableCell className="p-2 text-xs text-center">
                            <Badge variant="secondary">{scan.quantity}</Badge>
                        </TableCell>
                        <TableCell className="p-2 text-xs text-right">
                          <Tooltip>
                            <TooltipTrigger asChild>
                                <Button variant="ghost" size="icon" onClick={() => handleDecrementStagedScan(scan.ean)} disabled={scan.quantity <= 0} className="h-7 w-7">
                                    <Minus className="h-4 w-4" />
                                    <span className="sr-only">Disminuir uno</span>
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                                <p>Disminuir uno</p>
                            </TooltipContent>
                          </Tooltip>
                          <Tooltip>
                            <TooltipTrigger asChild>
                                <Button variant="ghost" size="icon" onClick={() => handleDeleteStagedScan(scan.ean)} className="h-7 w-7">
                                    <Trash2 className="h-4 w-4 text-destructive" />
                                    <span className="sr-only">Eliminar línea</span>
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                                <p>Eliminar línea</p>
                            </TooltipContent>
                          </Tooltip>
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center h-24">No hay escaneos preparados.</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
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
                  <ul className="mt-2 list-disc list-inside space-y-1">
                      <li><strong>Zona:</strong> {submissionDetails?.zoneName}</li>
                      <li><strong>Conteo:</strong> {submissionDetails?.countNumber}</li>
                      <li><strong>Cantidad de Códigos EAN:</strong> {submissionDetails?.uniqueEanCount}</li>
                      <li><strong>Cantidad Total de Escaneos:</strong> {submissionDetails?.totalScanCount}</li>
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
