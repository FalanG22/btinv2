
"use client";

import type { ReactNode } from 'react';
import Sidebar from '@/components/layout/sidebar';
import MobileSidebar from '@/components/layout/mobile-sidebar';
import { useUser } from '@/auth';
import { useRouter, usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { Loader2 } from 'lucide-react';

function AuthGuard({ children }: { children: ReactNode }) {
  const { user, isUserLoading } = useUser();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    // Wait until loading is complete before checking for user
    if (!isUserLoading && !user) {
      router.push('/login');
    }
  }, [user, isUserLoading, router]);

  // Show loading indicator while user state is being determined
  if (isUserLoading) {
    return (
        <div className="flex min-h-screen w-full flex-col bg-muted/40 items-center justify-center gap-4">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            <p className="text-muted-foreground">Verificando sesión y permisos...</p>
        </div>
    );
  }

  // If user is authenticated, render the children which will be the full layout
  if (user) {
    return (
      <div className="flex min-h-screen w-full flex-col bg-muted/40">
        <Sidebar user={user} pathname={pathname} />
        <div className="flex flex-col sm:gap-4 sm:py-4 sm:pl-14">
          <MobileSidebar user={user} pathname={pathname} />
          <main className="flex-1 items-start p-4 sm:px-6 sm:py-0 md:gap-8">
              {children}
          </main>
        </div>
      </div>
    );
  }

  // If not loading and no user, this will be briefly rendered before redirect kicks in
  return null;
}


export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      {children}
    </AuthGuard>
  );
}
