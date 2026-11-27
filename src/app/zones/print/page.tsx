
'use client';

import { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import type { Zone } from '@/lib/data';
import QRCode from 'qrcode';
import { getZones } from '@/lib/actions'; // Import the server action
import { useUser, useDoc, useMemoFirebase, useFirestore } from "@/auth";
import { doc } from '@/auth';
import type { User as AppUser } from "@/lib/data";

function PrintableZone({ zone, qrCodeUrl }: { zone: Zone, qrCodeUrl: string }) {
  return (
    <div className="flex flex-col items-center justify-center border-2 border-dashed border-gray-400 p-4 break-inside-avoid">
        <h2 className="text-3xl font-bold mb-2">{zone.name}</h2>
        {qrCodeUrl ? (
            <img src={qrCodeUrl} alt={`QR Code for ${zone.name}`} className="w-48 h-48" />
        ) : (
            <div className="w-48 h-48 bg-gray-200 flex items-center justify-center">
                <p className="text-sm text-gray-500">Generando QR...</p>
            </div>
        )}
        <p className="text-center text-sm mt-2 text-gray-600">{zone.description}</p>
    </div>
  );
}

function PrintPageContent() {
    const searchParams = useSearchParams();
    const { user } = useUser();
    const [allZones, setAllZones] = useState<Zone[]>([]);
    const [zonesToPrint, setZonesToPrint] = useState<Zone[]>([]);
    const [qrCodes, setQrCodes] = useState<Record<string, string>>({});
    const [isLoading, setIsLoading] = useState(true);

    const userProfileRef = useMemoFirebase(() => user ? doc(useFirestore(), 'users', user.uid) : null, [user]);
    const { data: userProfile } = useDoc<AppUser>(userProfileRef);
    
    // Fetch all zones for the company
    useEffect(() => {
        if (userProfile?.company) {
            setIsLoading(true);
            getZones(userProfile.company)
                .then(data => {
                    setAllZones(data);
                    setIsLoading(false);
                })
                .catch(err => {
                    console.error("Error fetching zones:", err);
                    setIsLoading(false);
                });
        }
    }, [userProfile]);

    // Filter zones to print once all zones are loaded
    useEffect(() => {
        if (isLoading || allZones.length === 0) return;

        const fromZoneId = searchParams.get('from');
        const toZoneId = searchParams.get('to');
        
        if (!fromZoneId || !toZoneId) return;

        try {
            const sortedZones = allZones.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
            const fromIndex = sortedZones.findIndex(z => z.id === fromZoneId);
            const toIndex = sortedZones.findIndex(z => z.id === toZoneId);
            
            if (fromIndex !== -1 && toIndex !== -1 && toIndex >= fromIndex) {
                setZonesToPrint(sortedZones.slice(fromIndex, toIndex + 1));
            }
        } catch (error) {
            console.error("Error filtering zones for printing:", error);
        }
    }, [searchParams, allZones, isLoading]);

    // Generate QR codes when zones to print are determined
    useEffect(() => {
        if (zonesToPrint.length > 0) {
            const generateQRCodes = async () => {
                const codes: Record<string, string> = {};
                for (const zone of zonesToPrint) {
                    try {
                        const url = await QRCode.toDataURL(zone.name, {
                           errorCorrectionLevel: 'H',
                           margin: 2,
                           width: 256
                        });
                        codes[zone.id] = url;
                    } catch (err) {
                        console.error(err);
                    }
                }
                setQrCodes(codes);
            };
            generateQRCodes();
        }
    }, [zonesToPrint]);
    
    // Trigger print dialog once everything is ready
    useEffect(() => {
        if (zonesToPrint.length > 0 && Object.keys(qrCodes).length > 0 && Object.keys(qrCodes).length === zonesToPrint.length) {
            // Delay print to ensure images are rendered
            setTimeout(() => window.print(), 500);
        }
    }, [qrCodes, zonesToPrint.length]);

    if (isLoading) {
        return <div className="p-10 text-center">Cargando zonas...</div>;
    }
    
    if (zonesToPrint.length === 0) {
        return <div className="p-10 text-center">No se encontraron zonas para imprimir en el rango seleccionado.</div>;
    }

    return (
        <main className="p-4 bg-white text-black">
            <div className="printable-area grid grid-cols-2 gap-4">
                {zonesToPrint.map(zone => (
                    <PrintableZone key={zone.id} zone={zone} qrCodeUrl={qrCodes[zone.id]} />
                ))}
            </div>
        </main>
    );
}

export default function PrintPage() {
    return (
        <Suspense fallback={<div className="p-10 text-center">Cargando...</div>}>
            <PrintPageContent />
        </Suspense>
    );
}
