
"use client";

import Link from "next/link";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuLabel,
  DropdownMenuSeparator
} from "@/components/ui/dropdown-menu";
import { LogOut, AreaChart, Users, Package, History, Monitor, ScanLine, Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";
import type { AppUser as User } from "@/auth";
import type { User as AppUser } from "@/lib/data";
import { navItems } from "./navigation";
import { Avatar, AvatarFallback } from "../ui/avatar";
import { useAuth, useDoc, useMemoFirebase } from "@/auth";
import { doc, getFirestore } from "@/auth";
import { DynamicLogo } from "./dynamic-logo";


const avatarCompanyStyles: Record<
  AppUser["company"],
  {
    bg: string;
    text: string;
  }
> = {
  SC: {
    bg: "bg-violet-600",
    text: "text-yellow-300",
  },
  BT: {
    bg: "bg-black",
    text: "text-white",
  },
  CM: {
    bg: "bg-yellow-400",
    text: "text-white",
  },
};

const sidebarCompanyStyles: Record<
  AppUser["company"],
  string
> = {
  SC: "bg-sidebar-bg-sc",
  BT: "bg-sidebar-bg-bt",
  CM: "bg-sidebar-bg-cm",
};


export default function Sidebar({ user, pathname }: { user: User, pathname: string }) {
  const auth = useAuth();
  const firestore = getFirestore(auth.app);

  const userProfileRef = useMemoFirebase(
    () => (user ? doc(firestore, "users", user.uid) : null),
    [firestore, user]
  );
  const { data: userProfile, isLoading: isUserLoading } = useDoc<AppUser>(userProfileRef);

  const userRole = userProfile?.role || 'user';

  const accessibleNavItems = navItems.filter(item => item.roles.includes(userRole) && !item.isReport && !item.isMaster && !item.isHistory && !item.isScan && !item.isAdmin && item.href !== '/company-sessions');
  const scanItems = navItems.filter(item => item.roles.includes(userRole) && item.isScan);
  const masterItems = navItems.filter(item => item.roles.includes(userRole) && item.isMaster);
  const reportItems = navItems.filter(item => item.roles.includes(userRole) && item.isReport);
  const historyItems = navItems.filter(item => item.roles.includes(userRole) && item.isHistory);
  const adminItems = navItems.filter(item => item.roles.includes(userRole) && item.isAdmin);
  const companySessionsItem = navItems.find(item => item.href === '/company-sessions' && item.roles.includes(userRole));
  
  const hasScansAccess = scanItems.length > 0;
  const isScansSectionActive = scanItems.some(item => pathname.startsWith(item.href));
  const hasMastersAccess = masterItems.length > 0;
  const isMastersSectionActive = masterItems.some(item => pathname.startsWith(item.href));
  const hasReportsAccess = reportItems.length > 0;
  const isReportsSectionActive = reportItems.some(item => pathname.startsWith(item.href));
  const hasHistoryAccess = historyItems.length > 0;
  const isHistorySectionActive = historyItems.some(item => pathname.startsWith(item.href));
  const hasAdminAccess = adminItems.length > 0;
  const isAdminSectionActive = adminItems.some(item => pathname.startsWith(item.href));
  
  const userInitials = (() => {
    if (userProfile?.name) {
      return userProfile.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
    }
    if (user.email) {
      return user.email[0].toUpperCase();
    }
    return 'U';
  })();

  const handleLogout = () => {
      auth.signOut();
  }
  
  const avatarStyles = userProfile?.company ? avatarCompanyStyles[userProfile.company] : null;
  const sidebarBgClass = userProfile?.company ? sidebarCompanyStyles[userProfile.company] : "bg-background";

  return (
    <aside className={cn("fixed inset-y-0 left-0 z-10 hidden w-14 flex-col border-r sm:flex", sidebarBgClass)}>
      <TooltipProvider>
        <nav className="flex flex-col items-center gap-4 px-2 sm:py-5">
          <Link href="/dashboard">
             <DynamicLogo company={userProfile?.company!} />
            <span className="sr-only">ZoneScan</span>
          </Link>
          
          {accessibleNavItems.map((item) => (
            <Tooltip key={item.href}>
              <TooltipTrigger asChild>
                <Link
                  href={item.href}
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 transition-colors hover:text-white md:h-8 md:w-8",
                    pathname.startsWith(item.href) ? "bg-white/10 text-white" : ""
                  )}
                >
                  <item.icon className="h-5 w-5" />
                  <span className="sr-only">{item.label}</span>
                </Link>
              </TooltipTrigger>
              <TooltipContent side="right">{item.label}</TooltipContent>
            </Tooltip>
          ))}

          {hasScansAccess && (
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={cn(
                        "flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 transition-colors hover:text-white md:h-8 md:w-8",
                        isScansSectionActive && "bg-white/10 text-white"
                      )}
                    >
                      <ScanLine className="h-5 w-5" />
                      <span className="sr-only">Escanear</span>
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="right">Escanear</TooltipContent>
              </Tooltip>
              <DropdownMenuContent side="right" align="start">
                <DropdownMenuLabel>Opciones de Escaneo</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {scanItems.map((item) => (
                  <Link href={item.href} key={item.href}>
                    <DropdownMenuItem className={cn("gap-2", pathname.startsWith(item.href) && "bg-accent/50")}>
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </DropdownMenuItem>
                  </Link>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

           {hasAdminAccess && (
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={cn(
                        "flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 transition-colors hover:text-white md:h-8 md:w-8",
                        isAdminSectionActive && "bg-white/10 text-white"
                      )}
                    >
                      <Shield className="h-5 w-5" />
                      <span className="sr-only">Admin</span>
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="right">Admin</TooltipContent>
              </Tooltip>
              <DropdownMenuContent side="right" align="start">
                <DropdownMenuLabel>Administración</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {adminItems.map((item) => (
                  <Link href={item.href} key={item.href}>
                    <DropdownMenuItem className={cn("gap-2", pathname.startsWith(item.href) && "bg-accent/50")}>
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </DropdownMenuItem>
                  </Link>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {hasMastersAccess && (
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={cn(
                        "flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 transition-colors hover:text-white md:h-8 md:w-8",
                        isMastersSectionActive && "bg-white/10 text-white"
                      )}
                    >
                      <Package className="h-5 w-5" />
                      <span className="sr-only">Maestros</span>
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="right">Maestros</TooltipContent>
              </Tooltip>
              <DropdownMenuContent side="right" align="start">
                <DropdownMenuLabel>Maestro de Artículos</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {masterItems.map((item) => (
                  <Link href={item.href} key={item.href}>
                    <DropdownMenuItem className={cn("gap-2", pathname.startsWith(item.href) && "bg-accent/50")}>
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </DropdownMenuItem>
                  </Link>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {hasHistoryAccess && (
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                     <Button
                      variant="ghost"
                      size="icon"
                      className={cn(
                        "flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 transition-colors hover:text-white md:h-8 md:w-8",
                        isHistorySectionActive && "bg-white/10 text-white"
                      )}
                    >
                      <History className="h-5 w-5" />
                      <span className="sr-only">Historiales</span>
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="right">Historiales</TooltipContent>
              </Tooltip>
              <DropdownMenuContent side="right" align="start">
                <DropdownMenuLabel>Historial de Escaneos</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {historyItems.map((item) => (
                  <Link href={item.href} key={item.href}>
                    <DropdownMenuItem className={cn("gap-2", pathname.startsWith(item.href) && "bg-accent/50")}>
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </DropdownMenuItem>
                  </Link>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          
          {hasReportsAccess && (
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={cn(
                        "flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 transition-colors hover:text-white md:h-8 md:w-8",
                        isReportsSectionActive && "bg-white/10 text-white"
                      )}
                    >
                      <AreaChart className="h-5 w-5" />
                      <span className="sr-only">Reportes</span>
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="right">Reportes</TooltipContent>
              </Tooltip>
              <DropdownMenuContent side="right" align="start">
                <DropdownMenuLabel>Reportería</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {reportItems.map((item) => (
                  <Link href={item.href} key={item.href}>
                    <DropdownMenuItem className={cn("gap-2", pathname.startsWith(item.href) && "bg-accent/50")}>
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </DropdownMenuItem>
                  </Link>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {companySessionsItem && (
             <Tooltip>
              <TooltipTrigger asChild>
                <Link
                  href={companySessionsItem.href}
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 transition-colors hover:text-white md:h-8 md:w-8",
                    pathname.startsWith(companySessionsItem.href) ? "bg-white/10 text-white" : ""
                  )}
                >
                  <Monitor className="h-5 w-5" />
                  <span className="sr-only">{companySessionsItem.label}</span>
                </Link>
              </TooltipTrigger>
              <TooltipContent side="right">{companySessionsItem.label}</TooltipContent>
            </Tooltip>
          )}
        </nav>
        <div className="mt-auto flex flex-col items-center gap-4 px-2 sm:py-5">
            <DropdownMenu>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <DropdownMenuTrigger asChild>
                             <Button variant="ghost" size="icon" className="rounded-full h-9 w-9 md:h-8 md:w-8">
                                <Avatar className="h-8 w-8">
                                    {isUserLoading || !avatarStyles ? (
                                        <AvatarFallback>{isUserLoading ? '...' : userInitials}</AvatarFallback>
                                    ) : (
                                         <AvatarFallback className={cn("font-bold", avatarStyles.bg, avatarStyles.text)}>
                                            {userInitials}
                                        </AvatarFallback>
                                    )}
                                </Avatar>
                                <span className="sr-only">User Menu</span>
                            </Button>
                        </DropdownMenuTrigger>
                    </TooltipTrigger>
                    <TooltipContent side="right">Perfil de Usuario</TooltipContent>
                </Tooltip>
                <DropdownMenuContent side="right" align="end">
                    <DropdownMenuLabel>
                        <div className="flex flex-col space-y-1">
                            <p className="text-sm font-medium leading-none">{userProfile?.name}</p>
                            <p className="text-xs leading-none text-muted-foreground">{user.email}</p>
                        </div>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={handleLogout}>
                       <LogOut className="mr-2 h-4 w-4" />
                       <span>Cerrar Sesión</span>
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
      </TooltipProvider>
    </aside>
  );
}
