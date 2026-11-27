
"use client"

import { useUser } from '@/auth';
import { redirect } from 'next/navigation';
import { useEffect } from 'react';

export default function Home() {
  const { user, isUserLoading } = useUser();
  
  useEffect(() => {
    if (!isUserLoading) {
        if (user) {
            redirect('/dashboard');
        } else {
            redirect('/login');
        }
    }
  }, [user, isUserLoading]);

  return (
    <div className="flex min-h-screen w-full items-center justify-center">
        <p>Cargando aplicación...</p>
    </div>
  );
}
