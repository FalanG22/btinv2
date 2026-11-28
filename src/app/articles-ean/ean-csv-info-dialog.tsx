
"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Info } from "lucide-react";

export function EanCsvInfoDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="gap-1">
          <Info className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Formato CSV</span>
          <span className="inline sm:hidden">Info</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Formato de Importación de EANs (CSV)</DialogTitle>
          <DialogDescription>
            Para importar artículos EAN correctamente, tu archivo CSV debe seguir la siguiente estructura y formato.
          </DialogDescription>
        </DialogHeader>
        <div className="py-4">
          <h4 className="font-semibold mb-2">Columnas Requeridas:</h4>
          <p className="text-sm text-muted-foreground mb-4">
            El archivo debe contener las siguientes tres columnas. La primera fila debe ser la cabecera con estos nombres exactos.
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre de Columna</TableHead>
                <TableHead>Tipo de Dato</TableHead>
                <TableHead>Descripción y Condiciones</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell><Badge variant="secondary">code</Badge></TableCell>
                <TableCell>Texto</TableCell>
                <TableCell>El código EAN único del producto. Puede ser cualquier texto o número.</TableCell>
              </TableRow>
              <TableRow>
                <TableCell><Badge variant="secondary">sku</Badge></TableCell>
                <TableCell>Texto</TableCell>
                <TableCell>El código de artículo (SKU) interno.</TableCell>
              </TableRow>
              <TableRow>
                <TableCell><Badge variant="secondary">description</Badge></TableCell>
                <TableCell>Texto</TableCell>
                <TableCell>Una breve descripción del producto.</TableCell>
              </TableRow>
            </TableBody>
          </Table>

          <h4 className="font-semibold mt-6 mb-2">Ejemplo de Archivo:</h4>
          <pre className="text-sm bg-muted p-4 rounded-md overflow-x-auto">
            <code>
{`code,sku,description
7796448205154,SKU-COL-01,Colchón Bedtime
EAN-CUSTOM-123,SKU-COL-02,Almohada Bedtime`}
            </code>
          </pre>
        </div>
        <DialogFooter>
          <DialogTrigger asChild>
            <Button>Entendido</Button>
          </DialogTrigger>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
