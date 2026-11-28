
'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { getProductsPage } from '@/lib/actions';
import type { Product } from '@/lib/data';
import { usePersistentState } from '@/hooks/use-persistent-state';
import { useToast } from '@/hooks/use-toast';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';


import PageHeader from '@/components/page-header';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Combobox } from '@/components/ui/combobox';
import { Printer, Cog, Loader2 } from 'lucide-react';
import { useUser, useDoc, useMemoFirebase, useFirestore } from '@/auth';
import { doc } from '@/auth';
import type { User as AppUser } from '@/lib/data';
import { Skeleton } from '@/components/ui/skeleton';

const printSchema = z.object({
  productId: z.string().min(1, 'Debes seleccionar un producto.'),
  content: z.string().optional(),
  labelCount: z
    .number({ invalid_type_error: 'Debe ser un número' })
    .min(1, 'Debes imprimir al menos una etiqueta.'),
});

const configSchema = z.object({
  width: z.number().min(1),
  height: z.number().min(1),
});

type PrintFormValues = z.infer<typeof printSchema>;

function getPrintableLabelHtml({
  product,
  content,
  qrCodeUrl,
  barcodeSvg,
  width,
  height,
}: {
  product: Product;
  content?: string;
  qrCodeUrl: string;
  barcodeSvg: string;
  width: number;
  height: number;
}) {
    // --- Estilos Estáticos en Milímetros ---
    const containerStyle = `
        width: ${width}mm; 
        height: ${height}mm; 
        display: flex; 
        flex-direction: column; 
        align-items: center; 
        justify-content: space-around; 
        padding: 1mm; 
        box-sizing: border-box; 
        font-family: Arial, sans-serif; 
        overflow: hidden;
    `;

    const textContainerStyle = `text-align: center; line-height: 1.2;`;
    const skuStyle = `font-size: 4.5mm; font-weight: bold; margin: 0;`;
    const descStyle = `font-size: 3.5mm; margin: 0;`;
    const contentStyle = `font-size: 3mm; font-style: italic; margin: 0;`;
    const qrContainerStyle = `width: ${height * 0.4}mm; height: ${height * 0.4}mm;`;
    const barcodeContainerStyle = `width: 90%; height: ${height * 0.3}mm;`;
    

    const contentHtml = content
        ? `<p style="${contentStyle}">${content}</p>`
        : '';

    return `
    <div style="${containerStyle}" class="printable-label-inner">
      
      <div style="${textContainerStyle}">
        <p style="${skuStyle}">${product.sku}</p>
        <p style="${descStyle}">${product.description}</p>
        ${contentHtml}
      </div>

      <div style="${qrContainerStyle}">
          ${qrCodeUrl ? `<img src="${qrCodeUrl}" alt="QR" style="width: 100%; height: 100%; object-fit: contain;" />` : ''}
      </div>
      
      <div style="${barcodeContainerStyle}">
        ${barcodeSvg}
      </div>

    </div>
  `;
}


export function ZplPrinterClient() {
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isPrinting, setIsPrinting] = useState(false);
  const [config, setConfig] = usePersistentState('zplConfig', {
    width: 50,
    height: 30,
  });

  const { toast } = useToast();
  const router = useRouter();

  const { user } = useUser();
  const userProfileRef = useMemoFirebase(
    () => (user ? doc(useFirestore(), 'users', user.uid) : null),
    [user]
  );
  const { data: userProfile, isLoading: isUserLoading } =
    useDoc<AppUser>(userProfileRef);

  useEffect(() => {
    if (userProfile && !['admin', 'Etiquetas'].includes(userProfile.role)) {
      toast({
        title: 'Acceso Denegado',
        description: 'No tienes permiso para acceder a esta página.',
        variant: 'destructive',
      });
      router.push('/dashboard');
    }
  }, [userProfile, router, toast]);

  useEffect(() => {
    getProductsPage({ type: 'ean', limit: -1 }) // -1 para obtener todos los productos
      .then(({ products, error }) => {
        if (products) {
          const productsWithId = products.map(p => ({ ...p, id: p.code }));
          setProducts(productsWithId);
        }
        if (error) {
          toast({
            title: 'Error al cargar productos',
            description: error,
            variant: 'destructive',
          });
        }
      })
      .finally(() => setIsLoading(false));
  }, [toast]);

  const form = useForm<PrintFormValues>({
    resolver: zodResolver(printSchema),
    defaultValues: {
      productId: undefined,
      content: '',
      labelCount: 1,
    },
  });

  const configForm = useForm<z.infer<typeof configSchema>>({
    resolver: zodResolver(configSchema),
    defaultValues: config,
  });

  const productOptions = useMemo(
    () =>
      products.map(p => ({
        label: `${p.sku} - ${p.description}`,
        value: p.id!,
      })),
    [products]
  );

  const onSubmit = async (values: PrintFormValues) => {
    setIsPrinting(true);
    const selectedProduct = products.find(p => p.id === values.productId);
    if (!selectedProduct) {
      toast({
        title: 'Error',
        description: 'Producto no encontrado',
        variant: 'destructive',
      });
      setIsPrinting(false);
      return;
    }

    try {
      const qrCodeUrl = await QRCode.toDataURL(selectedProduct.code, {
        errorCorrectionLevel: 'H',
        margin: 1,
        width: 256,
      });

      const barcodeElement = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      JsBarcode(barcodeElement, selectedProduct.code, {
          format: 'CODE128',
          displayValue: true,
          fontSize: 18, // Tamaño de fuente estático y legible
          width: 2.5,   // Grosor de barra estático
          height: 80,  // Altura de barra estática
      });
      const barcodeSvg = barcodeElement.outerHTML;

      const printWindow = window.open('', '_blank');
      if (!printWindow) {
        throw new Error(
          'No se pudo abrir la ventana de impresión. Revisa si tu navegador bloquea pop-ups.'
        );
      }

      const labelHtml = getPrintableLabelHtml({
          product: selectedProduct,
          content: values.content,
          qrCodeUrl: qrCodeUrl,
          barcodeSvg: barcodeSvg,
          width: config.width,
          height: config.height,
        });

      let fullHtml = '<html><head><title>Imprimir Etiquetas</title>';
      fullHtml += '<style>@media print { @page { margin: 0; size: ' + config.width + 'mm ' + config.height + 'mm; } body { margin: 0; } .printable-label-inner { border: 0 !important; } } body { margin: 0; font-family: Arial, sans-serif; } .label-page-break { page-break-after: always; display: block; } .printable-label-inner { border: 1px dashed #ccc; box-sizing: border-box; } svg { width: 100%; height: 100%; object-fit: contain; } </style>';
      fullHtml += '</head><body>';

      for (let i = 0; i < values.labelCount; i++) {
        fullHtml += `<div class="label-page-break">${labelHtml}</div>`;
      }

      fullHtml += '</body></html>';

      printWindow.document.write(fullHtml);
      printWindow.document.close();

      setTimeout(() => {
        printWindow.focus();
        printWindow.print();
        printWindow.close();
        setIsPrinting(false);
      }, 500);

    } catch (error: any) {
      toast({
        title: 'Error de Impresión',
        description: error.message,
        variant: 'destructive',
      });
      setIsPrinting(false);
    }
  };

  const onConfigSubmit = (values: z.infer<typeof configSchema>) => {
    setConfig(values);
    toast({
      title: 'Configuración Guardada',
      description: 'El tamaño de la etiqueta ha sido actualizado.',
    });
  };

  if (isLoading || isUserLoading) {
    return <Skeleton className="h-96 w-full" />;
  }

  if (!userProfile || !['admin', 'Etiquetas'].includes(userProfile.role)) {
    return null;
  }

  return (
    <>
      <PageHeader
        title="Impresión de Etiquetas"
        description="Selecciona un producto EAN y genera etiquetas para imprimir."
      />
      <div className="grid gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2 grid gap-8">
          <Card>
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)}>
                <CardHeader>
                  <CardTitle>Generador de Etiquetas</CardTitle>
                  <CardDescription>
                    Completa los campos para imprimir tus etiquetas.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-6">
                  <FormField
                    control={form.control}
                    name="productId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Producto (EAN)</FormLabel>
                        <FormControl>
                          <Combobox
                            options={productOptions}
                            value={field.value}
                            onChange={field.onChange}
                            placeholder="Selecciona un producto"
                            searchPlaceholder="Buscar por SKU o descripción..."
                            emptyText="No se encontraron productos EAN."
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div className="grid md:grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="content"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Contenido (Opcional)</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              placeholder="Ej: 100 mts, Lote 123"
                            />
                          </FormControl>
                          <FormDescription>
                            Texto adicional que aparecerá en la etiqueta.
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="labelCount"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Cantidad de Etiquetas</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              {...field}
                              onChange={e =>
                                field.onChange(parseInt(e.target.value, 10) || 0)
                              }
                            />
                          </FormControl>
                          <FormDescription>
                            Número de copias a imprimir.
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </CardContent>
                <CardFooter>
                  <Button type="submit" disabled={isPrinting}>
                    {isPrinting ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Printer className="mr-2 h-4 w-4" />
                    )}
                    {isPrinting ? 'Generando...' : 'Imprimir'}
                  </Button>
                </CardFooter>
              </form>
            </Form>
          </Card>
        </div>

        <div className="lg:col-span-1">
          <Card>
            <Form {...configForm}>
              <form onSubmit={configForm.handleSubmit(onConfigSubmit)}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Cog className="h-5 w-5" /> Configuración de Etiqueta
                  </CardTitle>
                  <CardDescription>
                    Define el tamaño de la etiqueta en milímetros. Los valores
                    se guardarán.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4">
                  <FormField
                    control={configForm.control}
                    name="width"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Ancho (mm)</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            {...field}
                            onChange={e =>
                              field.onChange(parseInt(e.target.value, 10) || 0)
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={configForm.control}
                    name="height"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Alto (mm)</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            {...field}
                            onChange={e =>
                              field.onChange(parseInt(e.target.value, 10) || 0)
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
                <CardFooter>
                  <Button type="submit">Guardar Configuración</Button>
                </CardFooter>
              </form>
            </Form>
          </Card>
        </div>
      </div>
    </>
  );
}
