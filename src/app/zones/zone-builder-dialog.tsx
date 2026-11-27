
"use client";

import { useTransition, useState, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { addZonesBatch } from "@/lib/actions";
import { zoneBuilderSchema } from "@/lib/schemas";
import { useToast } from "@/hooks/use-toast";
import { useUser, useDoc, useFirestore, useMemoFirebase } from "@/auth";
import { doc } from "@/auth";
import type { User as AppUser } from "@/lib/data";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Loader2, PlusCircle, Wand2 } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";

type ZoneBuilderValues = z.infer<typeof zoneBuilderSchema>;

export function ZoneBuilderDialog() {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const { toast } = useToast();
  const { user } = useUser();
  const firestore = useFirestore();

  // Get user profile to pass the company
  const userProfileRef = useMemoFirebase(() => (user ? doc(firestore, "users", user.uid) : null), [user, firestore]);
  const { data: userProfile } = useDoc<AppUser>(userProfileRef);

  const form = useForm<ZoneBuilderValues>({
    resolver: zodResolver(zoneBuilderSchema),
    defaultValues: {
      streetPrefix: 'C',
      streetFrom: 1,
      streetTo: 5,
      rackPrefix: 'E',
      rackFrom: 1,
      rackTo: 4,
    },
  });

  const watch = form.watch();

  const previewZones = useMemo(() => {
    const { streetPrefix, streetFrom, streetTo, rackPrefix, rackFrom, rackTo } = watch;
    const isValid = streetFrom > 0 && streetTo >= streetFrom && rackFrom > 0 && rackTo >= rackFrom;
    
    if (!isValid) return [];
    
    const zones = [];
    for (let s = streetFrom; s <= streetTo; s++) {
      for (let r = rackFrom; r <= rackTo; r++) {
        const street = s.toString().padStart(2, '0');
        const rack = r.toString().padStart(2, '0');
        zones.push(`${streetPrefix}${street}-${rackPrefix}${rack}`);
      }
    }
    return zones;
  }, [watch]);

  const onSubmit = (values: ZoneBuilderValues) => {
    if (!user) {
        toast({ title: "Error", description: "Debes iniciar sesión para crear zonas.", variant: "destructive" });
        return;
    }
     if (!userProfile?.company) {
        toast({ title: "Error", description: "No se pudo determinar tu empresa. Tu perfil puede estar incompleto.", variant: "destructive" });
        return;
    }
    startTransition(async () => {
      const result = await addZonesBatch(user.uid, userProfile.company, values);
      if (result.error) {
        toast({ title: "Error", description: result.error, variant: "destructive" });
      } else {
        toast({ title: "Éxito", description: result.success });
        setOpen(false);
        form.reset();
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
          <Button size="sm" className="gap-1">
            <PlusCircle className="h-3.5 w-3.5" />
            Añadir Zonas
          </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[650px]">
        <DialogHeader>
          <DialogTitle>Constructor de Zonas</DialogTitle>
          <DialogDescription>
            Genera rápidamente múltiples zonas basadas en un diseño de calles y estanterías.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="grid grid-cols-2 gap-x-8 gap-y-4 py-4">
            
            <div className="col-span-1 space-y-4">
              <FormField
                control={form.control}
                name="streetPrefix"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Prefijo de Calle</FormLabel>
                    <FormControl>
                      <Input placeholder="ej., C" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="streetFrom"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Desde</FormLabel>
                      <FormControl>
                        <Input type="number" {...field} onChange={e => field.onChange(parseInt(e.target.value, 10) || 0)} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                 <FormField
                  control={form.control}
                  name="streetTo"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Hasta</FormLabel>
                      <FormControl>
                        <Input type="number" {...field} onChange={e => field.onChange(parseInt(e.target.value, 10) || 0)} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
               <FormField
                control={form.control}
                name="rackPrefix"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Prefijo de Estantería</FormLabel>
                    <FormControl>
                      <Input placeholder="ej., E o R" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="grid grid-cols-2 gap-4">
                 <FormField
                  control={form.control}
                  name="rackFrom"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Desde</FormLabel>
                      <FormControl>
                        <Input type="number" {...field} onChange={e => field.onChange(parseInt(e.target.value, 10) || 0)} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                 <FormField
                  control={form.control}
                  name="rackTo"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Hasta</FormLabel>
                      <FormControl>
                        <Input type="number" {...field} onChange={e => field.onChange(parseInt(e.target.value, 10) || 0)} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            <div className="col-span-1 space-y-2">
                <FormLabel>Vista Previa ({previewZones.length} zonas)</FormLabel>
                <ScrollArea className="h-64 w-full rounded-md border p-4">
                    {previewZones.length > 0 ? (
                         <div className="flex flex-wrap gap-2">
                            {previewZones.map(zoneName => (
                                <Badge key={zoneName} variant="secondary">{zoneName}</Badge>
                            ))}
                        </div>
                    ) : (
                        <div className="flex items-center justify-center h-full">
                            <p className="text-sm text-muted-foreground">Ajusta los rangos para ver una vista previa.</p>
                        </div>
                    )}
                </ScrollArea>
            </div>

            <DialogFooter className="col-span-2 mt-4">
                <Button type="submit" disabled={isPending || previewZones.length === 0 || !userProfile}>
                {isPending ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                    <Wand2 className="mr-2 h-4 w-4" />
                )}
                Generar Zonas
                </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
