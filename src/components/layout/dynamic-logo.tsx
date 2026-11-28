"use client";

import { Warehouse } from "lucide-react";
import type { User as AppUser } from "@/lib/data";
import { cn } from "@/lib/utils";
import { Skeleton } from "../ui/skeleton";

type DynamicLogoProps = {
  company: AppUser["company"];
  className?: string;
};

const companyStyles: Record<
  AppUser["company"],
  {
    bg: string;
    text: string;
    icon: string;
  }
> = {
  SC: {
    bg: "bg-violet-600",
    text: "text-yellow-300",
    icon: "text-violet-200",
  },
  BT: {
    bg: "bg-black",
    text: "text-white",
    icon: "text-gray-400",
  },
  CM: {
    bg: "bg-yellow-400",
    text: "text-white",
    icon: "text-yellow-600",
  },
};

export function DynamicLogo({ company, className }: DynamicLogoProps) {
  if (!company) {
    return <Skeleton className={cn("h-9 w-9 rounded-full md:h-8 md:w-8", className)} />;
  }
  const styles = companyStyles[company];

  return (
    <div
      className={cn(
        "group flex h-9 w-9 shrink-0 items-center justify-center gap-2 rounded-full text-lg font-semibold md:h-8 md:w-8 relative overflow-hidden",
        styles.bg,
        className
      )}
    >
      <Warehouse
        className={cn(
          "h-8 w-8 absolute -bottom-1 -right-1 opacity-50 group-hover:scale-110 transition-transform",
          styles.icon
        )}
      />
      <span
        className={cn(
          "relative z-10 text-xs font-bold",
          styles.text
        )}
      >
        {company}
      </span>
    </div>
  );
}
