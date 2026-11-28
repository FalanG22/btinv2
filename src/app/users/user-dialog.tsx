
"use client";

import { useTransition, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { useAuth, useUser } from "@/auth";

import { createUser, updateUser } from "@/lib/actions";
import type { User } from "@/lib/data";
import { userSchema } from "@/lib/schemas";
import { useToast } from "@/hooks/use-toast";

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2, UserPlus, Sparkles, Eye, EyeOff } from "lucide-react";

type UserDialogProps = {
  user?: User;
  children?: React.ReactNode;
};

export function UserDialog({ user: userProp, children }: UserDialogProps) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [showPassword, setShowPassword] = useState(false);
  const { toast } = useToast();
  const { user: initiatorUser } = useUser();
  const auth = useAuth();

  const isEditMode = !!userProp;

  const form = useForm<z.infer<typeof userSchema>>({
    resolver: zodResolver(userSchema),
    defaultValues: {
      id: userProp?.id,
      name: userProp?.name || "",
      email: userProp?.email || "",
      password: "",
      company: userProp?.company || undefined,
      role: userProp?.role || "user",
    },
  });

  const generatePassword = () => {
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()";
    let password = "";
    for (let i = 0; i < 12; i++) {
      password += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    form.setValue("password", password, { shouldValidate: true });
    toast({ title: "Contraseña Generada", description: "Se ha generado una nueva contraseña segura." });
  };


  const onSubmit = (values: z.infer<typeof userSchema>) => {
    if (!initiatorUser) {
      toast({ title: "Error", description: "Debes iniciar sesión para realizar esta acción.", variant: "destructive" });
      return;
    }
    startTransition(async () => {
        let result;
        if (isEditMode && userProp) {
            result = await updateUser(userProp.id, values, initiatorUser.uid);
        } else {
            result = await createUser(values, initiatorUser.uid);
        }
        
        if (result.error) {
            toast({ title: "Error", description: result.error, variant: "destructive" });
        } else {
            toast({ title: "Éxito", description: result.success });
            setOpen(false);
            
            if (!isEditMode) {
                form.reset({ name: "", email: "", password: "", role: "user" });
            } else if (auth.currentUser && auth.currentUser.uid === userProp?.id) {
                // Force a token refresh if the current user is editing their own role.
                try {
                    // Sesión local: el perfil se relee de MySQL al recargar.
                    toast({
                        title: "Permisos Actualizados",
                        description: "Tu rol ha sido actualizado. La página se recargará.",
                    });
                    // Reload the page to apply the new claims everywhere.
                    window.location.reload();
                } catch (e) {
                    toast({
                        title: "Error al actualizar permisos",
                        description: "No se pudo refrescar tu sesión. Por favor, cierra sesión y vuelve a iniciar.",
                        variant: "destructive",
                    });
                }
            }
        }
    });
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => {
        setOpen(isOpen);
        if (!isOpen) {
            form.reset({
              id: userProp?.id,
              name: userProp?.name || "",
              email: userProp?.email || "",
              password: "",
              company: userProp?.company || undefined,
              role: userProp?.role || "user",
            });
        }
    }}>
      <DialogTrigger asChild>
        {children || (
          <Button size="sm" className="gap-1">
            <UserPlus className="h-3.5 w-3.5" />
            Añadir Usuario
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{isEditMode ? "Editar Usuario" : "Crear Nuevo Usuario"}</DialogTitle>
          <DialogDescription>
            {isEditMode ? "Actualiza los detalles de este usuario." : "Completa los detalles para crear un nuevo usuario."}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 py-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nombre Completo</FormLabel>
                  <FormControl>
                    <Input placeholder="John Doe" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl>
                    <Input type="email" placeholder="john.doe@example.com" {...field} disabled={isEditMode} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
             {(
                <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                        <FormItem>
                            <FormLabel>{isEditMode ? "Nueva contraseña (opcional, el usuario deberá cambiarla)" : "Contraseña inicial (el usuario deberá cambiarla)"}</FormLabel>
                            <div className="flex gap-2">
                                <FormControl>
                                <div className="relative w-full">
                                    <Input
                                        type={showPassword ? "text" : "password"}
                                        placeholder={isEditMode ? "Dejar vacío para no cambiarla" : "Introduce una contraseña"}
                                        {...field}
                                    />
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2 text-muted-foreground"
                                        onClick={() => setShowPassword(!showPassword)}
                                    >
                                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </Button>
                                </div>
                                </FormControl>
                                <Button type="button" variant="outline" onClick={generatePassword} className="shrink-0 gap-1.5">
                                    <Sparkles className="h-4 w-4" />
                                    Generar
                                </Button>
                            </div>
                            <FormMessage />
                        </FormItem>
                    )}
                />
            )}
            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="company"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Empresa</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Selecciona..." />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="BT">BT</SelectItem>
                        <SelectItem value="SC">SC</SelectItem>
                        <SelectItem value="CM">CM</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="role"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Rol</FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Selecciona un rol" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="admin">Admin</SelectItem>
                        <SelectItem value="user">Usuario</SelectItem>
                        <SelectItem value="Etiquetas">Etiquetas</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <DialogFooter className="pt-4">
              <Button type="submit" disabled={isPending}>
                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {isEditMode ? "Guardar Cambios" : "Crear Usuario"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
