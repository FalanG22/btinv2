
"use client";
import { useUser } from "@/auth";
import { useToast } from "@/hooks/use-toast";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import Image from "next/image";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useEffect } from "react";
import { Warehouse, Loader2 } from "lucide-react";
import { login } from "@/lib/auth";

const loginSchema = z.object({
    email: z.string().email({ message: "Por favor, introduce un correo electrónico válido." }),
    password: z.string().min(6, { message: "La contraseña debe tener al menos 6 caracteres." }),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
    const { user, isUserLoading } = useUser();
    const { toast } = useToast();
    const router = useRouter();

    useEffect(() => {
        if (!isUserLoading && user) {
            router.push('/dashboard');
        }
    }, [user, isUserLoading, router]);

    const form = useForm<LoginFormValues>({
        resolver: zodResolver(loginSchema),
        defaultValues: {
            email: "",
            password: "",
        },
    });

    const onSubmit = async (data: LoginFormValues) => {
        form.clearErrors();
        const result = await login(data.email, data.password);
        if (result.error || !result.user) {
            toast({
                variant: "destructive",
                title: "Error de inicio de sesión",
                description: result.error || "Credenciales incorrectas.",
            });
            form.reset({ ...form.getValues(), password: "" });
            return;
        }
        toast({
            title: "Inicio de sesión exitoso",
            description: result.user.mustChangePassword ? "Tenés que cambiar tu contraseña temporal." : "Redirigiendo a tu Panel...",
        });
        window.location.href = result.user.mustChangePassword ? "/change-password" : "/dashboard";
    };

    if (isUserLoading || user) {
        return (
             <div className="flex items-center justify-center min-h-screen bg-background">
                <div className="flex flex-col items-center gap-4">
                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                    <p className="text-muted-foreground">Verificando sesión...</p>
                </div>
            </div>
        );
    }

    return (
        <main className="relative flex min-h-screen w-full items-center justify-center p-4">
            <Image
                src="https://www.indiawarehousing.in/wp-content/uploads/2025/08/How-to-Start-a-Warehousing-Business-in-India.jpg"
                alt="Almacén logístico"
                fill
                className="object-cover -z-10"
                data-ai-hint="warehouse logistics"
                priority
            />
            <div className="absolute inset-0 bg-black/70 -z-10" />
            
            <Card className="w-full max-w-sm bg-card/90 backdrop-blur-sm">
                 <CardHeader className="text-center">
                    <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 border border-primary/20">
                        <Warehouse className="h-8 w-8 text-primary" />
                    </div>
                    <CardTitle className="text-2xl font-bold">Bienvenido a BTSC</CardTitle>
                    <CardDescription>
                        Introduce tus credenciales para acceder.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                     <Form {...form}>
                        <form onSubmit={form.handleSubmit(onSubmit)} className="grid gap-4">
                            <FormField
                                control={form.control}
                                name="email"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Email</FormLabel>
                                        <FormControl>
                                            <Input
                                                type="email"
                                                placeholder="tu@email.com"
                                                {...field}
                                            />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                            <FormField
                                control={form.control}
                                name="password"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Contraseña</FormLabel>
                                        <FormControl>
                                            <Input 
                                                type="password" 
                                                placeholder="********" 
                                                {...field} 
                                            />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                            <Button type="submit" className="w-full mt-2" disabled={form.formState.isSubmitting}>
                                {form.formState.isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                                {form.formState.isSubmitting ? "Procesando..." : "Iniciar Sesión"}
                            </Button>
                        </form>
                    </Form>
                </CardContent>
            </Card>
        </main>
    );
}
