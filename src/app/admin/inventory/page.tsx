'use client';

import { Suspense } from 'react';
import PageHeader from '@/components/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { ArchiveInventoryClient } from './archive-inventory-client';

function InventoryPageSkeleton() {
  return (
    <>
      <PageHeader
        title="Gestión de Inventario"
        description="Archiva el inventario actual para empezar uno nuevo y consulta archivos pasados."
      />
      <div className="grid gap-8">
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    </>
  );
}

export default function InventoryPage() {
  return (
    <div className="grid flex-1 items-start gap-4 lg:gap-8">
      <Suspense fallback={<InventoryPageSkeleton />}>
        <ArchiveInventoryClient />
      </Suspense>
    </div>
  );
}
