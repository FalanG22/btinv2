"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { KeyRound, Loader2 } from "lucide-react";
import { useSession } from "@/auth";
import { changePassword } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";

const schema = z
    .object({
        currentPassword: z.string().min(1, { message: "Ingresá tu contraseña actual." }),
        newPassword: z.string().min(6, { message: "La nueva contraseña debe tener al menos 6 caracteres." }),
        confirmPassword: z.string(),
    })
    .refine((d) => d.newPassword === d.confirmPassword, { message: "Las contraseñas no coinciden.", path: ["confirmPassword"] })
    .refine((d) => d.newPassword !== d.currentPassword, { message: "La nueva contraseña debe ser distinta de la actual.", path: ["newPassword"] });

type Values = z.infer<typeof schema>;

export default function ChangePasswordPage() {
    const { user, isUserLoading, refresh, signOut } = useSession();
    const router = useRouter();
    const { toast } = useToast();
    const [done, setDone] = useState(false);
    const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" } });

    useEffect(() => {
        if (!isUserLoading && !user) router.replace("/login");
    }, [user, isUserLoading, router]);

    const onSubmit = async (values: Values) => {
        const result = await changePassword(values.currentPassword, values.newPassword);
        if (result.error) {
            toast({ variant: "destructive", title: "No se pudo cambiar la contraseña", description: result.error });
            return;
        }
        setDone(true);
        toast({ title: "Contraseña actualizada", description: "Ya podés usar el sistema con tu nueva contraseña." });
        await refresh();
        router.replace("/dashboard");
    };

    if (isUserLoading || !user) {
        return (
            <div className="flex min-h-screen items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
        );
    }

    return (
        <main className="flex min-h-screen w-full items-center justify-center bg-muted/40 p-4">
            <Card className="w-full max-w-sm">
                <CardHeader className="text-center">
                    <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-primary/20 bg-primary/10">
                        <KeyRound className="h-8 w-8 text-primary" />
                    </div>
                    <CardTitle className="text-2xl font-bold">Cambiar contraseña</CardTitle>
                    <CardDescription>
                        {user.mustChangePassword
                            ? `Hola ${user.name}. Estás usando una contraseña temporal: elegí una nueva para continuar.`
                            : "Elegí una nueva contraseña."}
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <Form {...form}>
                        <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4">
                            {(["currentPassword", "newPassword", "confirmPassword"] as const).map((name) => (
                                <FormField
                                    key={name}
                                    control={form.control}
                                    name={name}
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel>
                                                {name === "currentPassword" ? "Contraseña actual" : name === "newPassword" ? "Nueva contraseña" : "Repetir nueva contraseña"}
                                            </FormLabel>
                                            <FormControl>
                                                <Input type="password" autoComplete={name === "currentPassword" ? "current-password" : "new-password"} {...field} />
                                            </FormControl>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                            ))}
                            <Button type="submit" className="mt-2 w-full" disabled={form.formState.isSubmitting || done}>
                                {form.formState.isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                Guardar contraseña
                            </Button>
                            <Button type="button" variant="ghost" className="w-full" onClick={() => signOut()}>
                                Cerrar sesión
                            </Button>
                        </form>
                    </Form>
                </CardContent>
            </Card>
        </main>
    );
}
