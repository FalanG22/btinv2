import type { Metadata } from 'next';
import './globals.css';
import { Toaster } from "@/components/ui/toaster";
import { Inter } from 'next/font/google';
import { AuthProvider } from '@/auth';
import { getCurrentUser, type SessionUser } from '@/lib/auth';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
})

export const metadata: Metadata = {
  title: 'ZoneScan',
  description: 'Escanea productos y gestiona zonas logísticas',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // La sesión se resuelve en el servidor para que la página no espere un viaje extra desde el navegador.
  let initialUser: SessionUser | null | undefined;
  try {
    initialUser = await getCurrentUser();
  } catch {
    initialUser = undefined; // el cliente reintenta y muestra el error
  }

  return (
    <html lang="es" suppressHydrationWarning className={inter.variable}>
      <body className="font-body antialiased">
        <AuthProvider initialUser={initialUser}>
          {children}
          <Toaster />
        </AuthProvider>
      </body>
    </html>
  );
}
