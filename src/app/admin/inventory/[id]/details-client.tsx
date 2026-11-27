'use client';

import { useState, useEffect, useMemo } from 'react';
import { useUser, useDoc, useFirestore, useMemoFirebase } from '@/auth';
import { doc } from '@/auth';
import type { User as AppUser } from '@/lib/data';
import { getArchivedInventoryDetails } from '@/lib/actions';
import { format } from 'date-fns';
import { useRouter } from 'next/navigation';

import PageHeader from '@/components/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, FileText, FileKey } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { ExportButton } from '@/components/export-button';

type InventoryDetails = {
  inventory: {
    id: string;
    name: string;
    archivedAt: string;
    archivedBy: string;
  };
  eanScans: any[];
  seriesScans: any[];
};

export function ArchivedInventoryDetailsClient({
  inventoryId,
}: {
  inventoryId: string;
}) {
  const [details, setDetails] = useState<InventoryDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { user } = useUser();
  const router = useRouter();

  const userProfileRef = useMemoFirebase(
    () => (user ? doc(useFirestore(), 'users', user.uid) : null),
    [user]
  );
  const { data: userProfile } = useDoc<AppUser>(userProfileRef);

  useEffect(() => {
    if (userProfile?.company) {
      setIsLoading(true);
      getArchivedInventoryDetails(inventoryId, userProfile.company)
        .then(data => {
          if (data.error) {
            setError(data.error);
          } else {
            setDetails(data.data);
          }
        })
        .finally(() => setIsLoading(false));
    }
  }, [userProfile, inventoryId]);
  
  const eanSummary = useMemo(() => {
    if (!details?.eanScans) return { total: 0, unique: 0 };
    return {
        total: details.eanScans.reduce((sum, scan) => sum + scan.quantity, 0),
        unique: details.eanScans.length
    }
  }, [details?.eanScans]);

  const dataToExport = useMemo(() => {
    if (!details) return [];
    
    const eanExportData = details.eanScans.map(scan => ({
      EAN: scan.ean,
      SKU: scan.sku,
      Descripcion: scan.description,
      Cantidad: scan.quantity,
      Zona: scan.zoneName,
      Conteo: scan.countNumber,
    }));

    const seriesExportData = details.seriesScans.map(scan => ({
      Serie: scan.serial,
      SKU: scan.sku,
      Descripcion: scan.description,
      Zona: scan.zoneName,
      Conteo: scan.countNumber,
    }));

    return [
      { sheetName: 'Escaneos EAN', data: eanExportData },
      { sheetName: 'Escaneos Series', data: seriesExportData },
    ];

  }, [details]);

  if (isLoading) {
    return (
      <div className="space-y-8">
        <Skeleton className="h-10 w-3/4" />
        <div className="space-y-4">
          <Skeleton className="h-8 w-1/3" />
          <Skeleton className="h-48 w-full" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Error</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  
  if (!details) {
     return (
      <Alert>
        <AlertTitle>No Encontrado</AlertTitle>
        <AlertDescription>No se encontraron detalles para este inventario.</AlertDescription>
      </Alert>
    );
  }

  return (
    <>
      <PageHeader
        title={`Detalle de Inventario: ${details.inventory.name}`}
        description={`Archivado el ${format(new Date(details.inventory.archivedAt), 'dd/MM/yyyy')}`}
      >
        <div className="flex items-center gap-2">
            <ExportButton 
                data={dataToExport}
                filename={`Inventario_${details.inventory.name.replace(/ /g, '_')}`}
                disabled={isLoading}
            />
            <Button variant="outline" onClick={() => router.back()}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            Volver
            </Button>
        </div>
      </PageHeader>
      
      <div className="grid gap-8">
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <FileText className="h-5 w-5" />
                    Escaneos EAN ({eanSummary.total} unidades, {eanSummary.unique} códigos)
                </CardTitle>
            </CardHeader>
            <CardContent>
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>EAN/SKU</TableHead>
                            <TableHead>Descripción</TableHead>
                            <TableHead className="text-center">Cantidad</TableHead>
                            <TableHead>Zona</TableHead>
                            <TableHead className="text-center">Conteo</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {details.eanScans.length > 0 ? details.eanScans.map((scan, i) => (
                           <TableRow key={`ean-${i}`}>
                                <TableCell>
                                    <div className="font-medium">{scan.ean}</div>
                                    <div className="text-xs text-muted-foreground">{scan.sku}</div>
                                </TableCell>
                                <TableCell className="text-xs">{scan.description}</TableCell>
                                <TableCell className="text-center"><Badge variant="secondary">{scan.quantity}</Badge></TableCell>
                                <TableCell>{scan.zoneName}</TableCell>
                                <TableCell className="text-center">C{scan.countNumber}</TableCell>
                           </TableRow>
                        )) : (
                            <TableRow>
                                <TableCell colSpan={5} className="h-24 text-center">No hay escaneos EAN en este archivo.</TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </CardContent>
        </Card>
        
         <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <FileKey className="h-5 w-5" />
                    Escaneos de Series ({details.seriesScans.length} unidades)
                </CardTitle>
            </CardHeader>
            <CardContent>
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Serie/SKU</TableHead>
                            <TableHead>Descripción</TableHead>
                            <TableHead>Zona</TableHead>
                            <TableHead className="text-center">Conteo</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {details.seriesScans.length > 0 ? details.seriesScans.map((scan, i) => (
                           <TableRow key={`series-${i}`}>
                                <TableCell>
                                     <div className="font-medium">{scan.serial}</div>
                                    <div className="text-xs text-muted-foreground">{scan.sku}</div>
                                </TableCell>
                                <TableCell className="text-xs">{scan.description}</TableCell>
                                <TableCell>{scan.zoneName}</TableCell>
                                <TableCell className="text-center">C{scan.countNumber}</TableCell>
                           </TableRow>
                        )) : (
                            <TableRow>
                                <TableCell colSpan={4} className="h-24 text-center">No hay escaneos de Series en este archivo.</TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </CardContent>
        </Card>
      </div>
    </>
  );
}
