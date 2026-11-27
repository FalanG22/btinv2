
"use client";

import Link from "next/link";
import { PanelLeft, LogOut, AreaChart, ChevronDown, Package, Users, History, ScanLine, Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AppUser as User } from "@/auth";
import type { User as AppUser } from "@/lib/data";
import { navItems } from "./navigation";
import { useAuth, useDoc, useMemoFirebase } from "@/auth";
import { doc, getFirestore } from "@/auth";

import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Separator } from "../ui/separator";
import { DynamicLogo } from "./dynamic-logo";
import { Skeleton } from "../ui/skeleton";

const sidebarCompanyStyles: Record<
  AppUser["company"],
  string
> = {
  SC: "bg-sidebar-bg-sc",
  BT: "bg-sidebar-bg-bt",
  CM: "bg-sidebar-bg-cm",
};

const mobileHeaderCompanyStyles: Record<
  AppUser["company"],
  string
> = {
  SC: "bg-mobile-header-bg-sc",
  BT: "bg-mobile-header-bg-bt",
  CM: "bg-mobile-header-bg-cm",
};

export default function MobileSidebar({ user, pathname }: { user: User, pathname: string }) {
  const auth = useAuth();
  const firestore = getFirestore(auth.app);

  const userProfileRef = useMemoFirebase(
    () => (user ? doc(firestore, "users", user.uid) : null),
    [firestore, user]
  );
  const { data: userProfile, isLoading: isUserLoading } = useDoc<AppUser>(userProfileRef);
  
  const userRole = userProfile?.role || 'user';

  const accessibleNavItems = navItems.filter((item) => item.roles.includes(userRole) && !item.isReport && !item.isMaster && !item.isHistory && !item.isScan && !item.isAdmin && item.href !== '/company-sessions');
  const scanItems = navItems.filter((item) => item.roles.includes(userRole) && item.isScan);
  const masterItems = navItems.filter((item) => item.roles.includes(userRole) && item.isMaster);
  const reportItems = navItems.filter((item) => item.roles.includes(userRole) && item.isReport);
  const historyItems = navItems.filter((item) => item.roles.includes(userRole) && item.isHistory);
  const adminItems = navItems.filter((item) => item.roles.includes(userRole) && item.isAdmin);
  const companySessionsItem = navItems.find((item) => item.href === '/company-sessions' && item.roles.includes(userRole));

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


  const handleLogout = () => {
    auth.signOut();
  };
  
  const sidebarBgClass = userProfile?.company ? sidebarCompanyStyles[userProfile.company] : "bg-background";
  const mobileHeaderBgClass = userProfile?.company ? mobileHeaderCompanyStyles[userProfile.company] : "bg-background";

  return (
    <header className={cn("sticky top-0 z-30 flex h-14 items-center gap-4 border-b px-4 sm:static sm:h-auto sm:border-0 sm:bg-transparent sm:px-6 sm:hidden", mobileHeaderBgClass)}>
      <Sheet>
        <SheetTrigger asChild>
          <Button size="icon" variant="outline" className="sm:hidden">
            <PanelLeft className="h-5 w-5" />
            <span className="sr-only">Toggle Menu</span>
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className={cn("sm:max-w-xs", sidebarBgClass)}>
          <nav className="grid gap-6 text-lg font-medium text-white">
            <div className="flex items-center gap-4">
              <Link href="/dashboard">
                {isUserLoading ? (
                  <Skeleton className="h-10 w-10 rounded-full" />
                ) : (
                  <DynamicLogo company={userProfile?.company!} className="h-10 w-10" />
                )}
                 <span className="sr-only">ZoneScan</span>
              </Link>
               <div>
                  <p className="text-base font-semibold">{userProfile?.name || user.email}</p>
                  <p className="text-xs text-gray-300 capitalize">{userProfile?.role}</p>
              </div>
            </div>
            
            {accessibleNavItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-4 px-2.5 text-gray-300 hover:text-white",
                  pathname.startsWith(item.href) && "text-white font-semibold"
                )}
              >
                <item.icon className="h-5 w-5" />
                {item.label}
              </Link>
            ))}

            {hasScansAccess && (
               <Collapsible defaultOpen={isScansSectionActive}>
                <CollapsibleTrigger className={cn(
                    "flex w-full items-center justify-between gap-4 px-2.5 text-gray-300 hover:text-white [&[data-state=open]>svg]:rotate-180",
                    isScansSectionActive && "text-white font-semibold"
                )}>
                   <div className="flex items-center gap-4">
                    <ScanLine className="h-5 w-5" />
                    <span>Escanear</span>
                   </div>
                   <ChevronDown className="h-5 w-5 shrink-0 transition-transform duration-200" />
                </CollapsibleTrigger>
                <CollapsibleContent className="mt-2 grid gap-4 pl-11">
                  {scanItems.map((item) => (
                     <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        "flex items-center gap-3 text-sm text-gray-300 hover:text-white",
                        pathname.startsWith(item.href) && "text-white font-semibold"
                      )}
                    >
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </Link>
                  ))}
                </CollapsibleContent>
              </Collapsible>
            )}

            {hasAdminAccess && (
               <Collapsible defaultOpen={isAdminSectionActive}>
                <CollapsibleTrigger className={cn(
                    "flex w-full items-center justify-between gap-4 px-2.5 text-gray-300 hover:text-white [&[data-state=open]>svg]:rotate-180",
                    isAdminSectionActive && "text-white font-semibold"
                )}>
                   <div className="flex items-center gap-4">
                    <Shield className="h-5 w-5" />
                    <span>Admin</span>
                   </div>
                   <ChevronDown className="h-5 w-5 shrink-0 transition-transform duration-200" />
                </CollapsibleTrigger>
                <CollapsibleContent className="mt-2 grid gap-4 pl-11">
                  {adminItems.map((item) => (
                     <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        "flex items-center gap-3 text-sm text-gray-300 hover:text-white",
                        pathname.startsWith(item.href) && "text-white font-semibold"
                      )}
                    >
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </Link>
                  ))}
                </CollapsibleContent>
              </Collapsible>
            )}

            {hasMastersAccess && (
               <Collapsible defaultOpen={isMastersSectionActive}>
                <CollapsibleTrigger className={cn(
                    "flex w-full items-center justify-between gap-4 px-2.5 text-gray-300 hover:text-white [&[data-state=open]>svg]:rotate-180",
                    isMastersSectionActive && "text-white font-semibold"
                )}>
                   <div className="flex items-center gap-4">
                    <Package className="h-5 w-5" />
                    <span>Maestros</span>
                   </div>
                   <ChevronDown className="h-5 w-5 shrink-0 transition-transform duration-200" />
                </CollapsibleTrigger>
                <CollapsibleContent className="mt-2 grid gap-4 pl-11">
                  {masterItems.map((item) => (
                     <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        "flex items-center gap-3 text-sm text-gray-300 hover:text-white",
                        pathname.startsWith(item.href) && "text-white font-semibold"
                      )}
                    >
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </Link>
                  ))}
                </CollapsibleContent>
              </Collapsible>
            )}

            {hasHistoryAccess && (
              <Collapsible defaultOpen={isHistorySectionActive}>
                <CollapsibleTrigger className={cn(
                    "flex w-full items-center justify-between gap-4 px-2.5 text-gray-300 hover:text-white [&[data-state=open]>svg]:rotate-180",
                    isHistorySectionActive && "text-white font-semibold"
                )}>
                   <div className="flex items-center gap-4">
                    <History className="h-5 w-5" />
                    <span>Historiales</span>
                   </div>
                   <ChevronDown className="h-5 w-5 shrink-0 transition-transform duration-200" />
                </CollapsibleTrigger>
                <CollapsibleContent className="mt-2 grid gap-4 pl-11">
                  {historyItems.map((item) => (
                     <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        "flex items-center gap-3 text-sm text-gray-300 hover:text-white",
                        pathname.startsWith(item.href) && "text-white font-semibold"
                      )}
                    >
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </Link>
                  ))}
                </CollapsibleContent>
              </Collapsible>
            )}

            {hasReportsAccess && (
              <Collapsible defaultOpen={isReportsSectionActive}>
                <CollapsibleTrigger className={cn(
                    "flex w-full items-center justify-between gap-4 px-2.5 text-gray-300 hover:text-white [&[data-state=open]>svg]:rotate-180",
                    isReportsSectionActive && "text-white font-semibold"
                )}>
                   <div className="flex items-center gap-4">
                    <AreaChart className="h-5 w-5" />
                    <span>Reportes</span>
                   </div>
                   <ChevronDown className="h-5 w-5 shrink-0 transition-transform duration-200" />
                </CollapsibleTrigger>
                <CollapsibleContent className="mt-2 grid gap-4 pl-11">
                  {reportItems.map((item) => (
                     <Link
                      key={item.href}
                      href={item.href}
                      className={cn(
                        "flex items-center gap-3 text-sm text-gray-300 hover:text-white",
                        pathname.startsWith(item.href) && "text-white font-semibold"
                      )}
                    >
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </Link>
                  ))}
                </CollapsibleContent>
              </Collapsible>
            )}
            
             {companySessionsItem && (
               <Link
                key={companySessionsItem.href}
                href={companySessionsItem.href}
                className={cn(
                  "flex items-center gap-4 px-2.5 text-gray-300 hover:text-white",
                  pathname.startsWith(companySessionsItem.href) && "text-white font-semibold"
                )}
              >
                <companySessionsItem.icon className="h-5 w-5" />
                {companySessionsItem.label}
              </Link>
            )}
             <Separator className="bg-white/20"/>
             <button onClick={handleLogout} className="flex items-center gap-4 px-2.5 text-gray-300 hover:text-white text-lg font-medium text-left">
                <LogOut className="h-5 w-5" />
                Cerrar Sesión
            </button>
          </nav>
        </SheetContent>
      </Sheet>
    </header>
  );
}
