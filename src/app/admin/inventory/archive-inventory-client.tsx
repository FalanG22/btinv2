
'use client';

import { useState, useTransition, useEffect, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { format } from 'date-fns';
import { useUser, useDoc, useFirestore, useMemoFirebase } from '@/auth';
import { doc } from '@/auth';
import type { User as AppUser } from '@/lib/data';
import * as XLSX from 'xlsx';
import {
  archiveAndClearInventory,
  getArchivedInventories,
  getArchivedInventoryDetails,
  deleteArchivedInventory,
} from '@/lib/actions';
import { useToast } from '@/hooks/use-toast';
import { useRouter } from 'next/navigation';

import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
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
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Loader2, Archive, History, Eye, Trash2, Download, MoreHorizontal } from 'lucide-react';
import PageHeader from '@/components/page-header';
import { Skeleton } from '@/components/ui/skeleton';

const archiveSchema = z.object({
  name: z
    .string()
    .min(3, { message: 'El nombre debe tener al menos 3 caracteres.' }),
});

type ArchivedInventory = {
  id: string;
  name: string;
  archivedAt: string;
  archivedBy: string;
};

export function ArchiveInventoryClient() {
  const [isArchiving, startArchiving] = useTransition();
  const [isClient, setIsClient] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [archives, setArchives] = useState<ArchivedInventory[]>([]);
  const [isAlertOpen, setIsAlertOpen] = useState(false);
  const [isDeleteAlertOpen, setDeleteAlertOpen] = useState(false);
  const [selectedArchive, setSelectedArchive] = useState<ArchivedInventory | null>(null);

  const { user } = useUser();
  const { toast } = useToast();
  const router = useRouter();

  const userProfileRef = useMemoFirebase(
    () => (user ? doc(useFirestore(), 'users', user.uid) : null),
    [user]
  );
  const { data: userProfile } = useDoc<AppUser>(userProfileRef);

  const fetchArchives = async () => {
    if (userProfile?.company) {
      const data = await getArchivedInventories(userProfile.company);
      if (data) {
        setArchives(data);
      }
    }
  };
  
  useEffect(() => {
    setIsClient(true);
    if (userProfile?.company) {
      setIsLoading(true);
      fetchArchives().finally(() => setIsLoading(false));
    }
  }, [userProfile]);

  const form = useForm<z.infer<typeof archiveSchema>>({
    resolver: zodResolver(archiveSchema),
    defaultValues: {
      name: `Inventario-${format(new Date(), 'dd-MM-yyyy')}`,
    },
  });

  const onSubmit = (values: z.infer<typeof archiveSchema>) => {
    if (!user || !userProfile?.company) {
      toast({
        title: 'Error de autenticación',
        description: 'No se pudo verificar tu usuario o empresa.',
        variant: 'destructive',
      });
      return;
    }

    startArchiving(async () => {
      const result = await archiveAndClearInventory(
        user.uid,
        userProfile.company,
        values.name
      );

      if (result.error) {
        toast({
          title: 'Error al Archivar',
          description: result.error,
          variant: 'destructive',
        });
      } else {
        toast({
          title: 'Inventario Archivado',
          description: result.success,
          duration: 6000,
        });
        await fetchArchives();
        form.reset({
          name: `Inventario-${format(new Date(), 'dd-MM-yyyy')}`,
        });
      }
      setIsAlertOpen(false); // Close dialog regardless of outcome
    });
  };

  const handleExport = async (archive: ArchivedInventory) => {
    if (!userProfile?.company) return;

    toast({ title: 'Generando Exportación...', description: `Preparando datos para ${archive.name}.`});

    const result = await getArchivedInventoryDetails(archive.id, userProfile.company);
    
    if (result.error || !result.data) {
        toast({ title: 'Error de Exportación', description: result.error || 'No se encontraron datos.', variant: 'destructive'});
        return;
    }

    const { eanScans, seriesScans, stock } = result.data;
    
    const workbook = XLSX.utils.book_new();
    
    if (eanScans?.length > 0) {
        const eanData = eanScans.map((scan: any) => ({
            EAN: scan.ean, SKU: scan.sku, Descripcion: scan.description,
            Cantidad: scan.quantity, Zona: scan.zoneName, Conteo: scan.countNumber
        }));
        const eanSheet = XLSX.utils.json_to_sheet(eanData);
        XLSX.utils.book_append_sheet(workbook, eanSheet, 'Escaneos EAN');
    }

     if (seriesScans?.length > 0) {
        const seriesData = seriesScans.map((scan: any) => ({
            Serie: scan.serial, SKU: scan.sku, Descripcion: scan.description,
            Zona: scan.zoneName, Conteo: scan.countNumber
        }));
        const seriesSheet = XLSX.utils.json_to_sheet(seriesData);
        XLSX.utils.book_append_sheet(workbook, seriesSheet, 'Escaneos Series');
    }
    
    if (stock?.length > 0) {
        const stockSheet = XLSX.utils.json_to_sheet(stock.map((r: any) => ({ Serie: r.serial, SKU: r.sku })));
        XLSX.utils.book_append_sheet(workbook, stockSheet, 'Stock teórico');
    }

    if (workbook.SheetNames.length > 0) {
      XLSX.writeFile(workbook, `Inventario_${archive.name.replace(/ /g, '_')}.xlsx`);
      toast({ title: 'Exportación Exitosa', description: `Se ha descargado el archivo para ${archive.name}.` });
    } else {
      toast({ title: 'Nada que Exportar', description: 'No se encontraron escaneos en este inventario.', variant: 'destructive'});
    }
  };
  
  const handleDelete = () => {
    if (!selectedArchive || !userProfile?.company) return;

    startArchiving(async () => {
      const result = await deleteArchivedInventory(selectedArchive.id, userProfile.company);
      if (result.error) {
        toast({ title: 'Error al Eliminar', description: result.error, variant: 'destructive' });
      } else {
        toast({ title: 'Inventario Eliminado', description: result.success });
        await fetchArchives();
      }
      setDeleteAlertOpen(false);
      setSelectedArchive(null);
    });
  };
  
  const watchedName = form.watch('name');
  const isNameDuplicate = archives.some(archive => archive.name.toLowerCase() === watchedName.toLowerCase());

  return (
    <>
      <PageHeader
        title="Gestión de Inventario"
        description="Archiva el inventario actual para empezar uno nuevo y consulta archivos pasados."
      />

      <div className="grid gap-8 md:grid-cols-2">
        <Card className="md:col-span-1">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)}>
              <CardHeader>
                <CardTitle>Archivar y Limpiar Inventario</CardTitle>
                <CardDescription>
                  Esta acción guardará una copia de todos los escaneos actuales
                  y del stock teórico, y luego los eliminará, dejando el sistema
                  listo para un nuevo ciclo de inventario. Las colectoras limpian
                  sus lecturas viejas al sincronizar.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nombre del Archivo de Inventario</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Ej: Inventario Anual 2024"
                          {...field}
                        />
                      </FormControl>
                      {isNameDuplicate && (
                        <FormDescription className="text-destructive">
                          Este nombre de inventario ya existe.
                        </FormDescription>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
              <CardFooter>
                <AlertDialog open={isAlertOpen} onOpenChange={setIsAlertOpen}>
                  <AlertDialogTrigger asChild>
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={isArchiving || isNameDuplicate || !watchedName}
                    >
                      <Archive className="mr-2 h-4 w-4" />
                      Archivar y Limpiar
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        ¿Estás absolutamente seguro?
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        Esta acción es irreversible. Se copiarán todos los
                        datos de escaneo actuales a un archivo histórico y luego
                        se borrarán de las tablas operativas. No podrás
                        deshacerlo.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={isArchiving}>Cancelar</AlertDialogCancel>
                      <AlertDialogAction
                        type="submit"
                        onClick={form.handleSubmit(onSubmit)}
                        disabled={isArchiving}
                        className="bg-destructive hover:bg-destructive/90"
                      >
                        {isArchiving && (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        )}
                        {isArchiving ? 'Archivando...' : 'Sí, archivar y limpiar'}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </CardFooter>
            </form>
          </Form>
        </Card>

        <Card className="md:col-span-1">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="h-5 w-5" />
              Inventarios Archivados
            </CardTitle>
            <CardDescription>
              Consulta los datos de inventarios pasados.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nombre</TableHead>
                  <TableHead>Fecha</TableHead>
                  <TableHead className="text-right">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <>
                    <TableRow>
                      <TableCell colSpan={3}>
                        <Skeleton className="h-8 w-full" />
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell colSpan={3}>
                        <Skeleton className="h-8 w-full" />
                      </TableCell>
                    </TableRow>
                  </>
                ) : archives.length > 0 ? (
                  archives.map(archive => (
                    <TableRow key={archive.id}>
                      <TableCell className="font-medium">
                        {archive.name}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {isClient
                          ? format(new Date(archive.archivedAt), 'dd/MM/yyyy HH:mm')
                          : '...'}
                      </TableCell>
                      <TableCell className="text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuLabel>Acciones</DropdownMenuLabel>
                            <DropdownMenuItem onClick={() => router.push(`/admin/inventory/${archive.id}`)}>
                              <Eye className="mr-2 h-4 w-4" /> Ver Detalles
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleExport(archive)}>
                              <Download className="mr-2 h-4 w-4" /> Exportar a XLSX
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive" onClick={() => { setSelectedArchive(archive); setDeleteAlertOpen(true); }}>
                              <Trash2 className="mr-2 h-4 w-4" /> Eliminar
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell
                      colSpan={3}
                      className="text-center h-24 text-muted-foreground"
                    >
                      No hay inventarios archivados.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

       <AlertDialog open={isDeleteAlertOpen} onOpenChange={setDeleteAlertOpen}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>¿Confirmar eliminación?</AlertDialogTitle>
                    <AlertDialogDescription>
                        Esta acción es irreversible. Se eliminará permanentemente el inventario "{selectedArchive?.name}" y todos sus datos asociados.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={isArchiving}>Cancelar</AlertDialogCancel>
                    <AlertDialogAction
                        onClick={handleDelete}
                        disabled={isArchiving}
                        className="bg-destructive hover:bg-destructive/90"
                    >
                        {isArchiving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        {isArchiving ? 'Eliminando...' : 'Sí, eliminar'}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    </>
  );
}
