
"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { testAgentConnection } from "@/lib/actions";
import { Loader2, Zap } from "lucide-react";

export function TestConnectionButton() {
  const [isPending, startTransition] = useTransition();
  const { toast } = useToast();

  const handleTest = () => {
    startTransition(async () => {
      toast({
        title: "Probando Conexión...",
        description: "Enviando una solicitud al agente de sincronización.",
      });

      const result = await testAgentConnection();
      
      if (result.error) {
        toast({
          variant: "destructive",
          title: "Prueba de Conexión Fallida",
          description: result.error,
          duration: 9000,
        });
      } else {
        toast({
          title: "Prueba de Conexión Exitosa",
          description: result.success,
          className: "bg-green-600 text-white",
          duration: 9000,
        });
      }
    });
  };

  return (
    <Button
      onClick={handleTest}
      disabled={isPending}
      variant="outline"
    >
      {isPending ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        <Zap className="mr-2 h-4 w-4" />
      )}
      Probar Conexión API
    </Button>
  );
}
