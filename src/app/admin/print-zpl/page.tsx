'use client';

import { Suspense } from 'react';
import PageHeader from '@/components/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { ZplPrinterClient } from './zpl-print-client';

function ZplPageSkeleton() {
  return (
    <>
      <PageHeader
        title="Impresión de Etiquetas ZPL"
        description="Selecciona un producto y genera las etiquetas que necesites."
      />
      <div className="grid gap-8">
        <Skeleton className="h-96 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    </>
  );
}

export default function PrintZplPage() {
  return (
    <div className="grid flex-1 items-start gap-4 lg:gap-8">
      <Suspense fallback={<ZplPageSkeleton />}>
        <ZplPrinterClient />
      </Suspense>
    </div>
  );
}
