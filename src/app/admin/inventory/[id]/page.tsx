'use client';

import { Suspense } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { ArchivedInventoryDetailsClient } from './details-client';

function DetailsPageSkeleton() {
  return (
    <div className="space-y-8">
      <Skeleton className="h-10 w-3/4" />
      <div className="space-y-4">
        <Skeleton className="h-8 w-1/3" />
        <Skeleton className="h-48 w-full" />
      </div>
      <div className="space-y-4">
        <Skeleton className="h-8 w-1/3" />
        <Skeleton className="h-48 w-full" />
      </div>
    </div>
  );
}

export default function ArchivedInventoryDetailsPage({
  params,
}: {
  params: { id: string };
}) {
  return (
    <div className="grid flex-1 items-start gap-4 lg:gap-8">
      <Suspense fallback={<DetailsPageSkeleton />}>
        <ArchivedInventoryDetailsClient inventoryId={params.id} />
      </Suspense>
    </div>
  );
}
