import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ar.com.bedtime.btscinv',
  appName: 'BT Inventario',
  webDir: 'dist',
  plugins: {
    // Las llamadas salen por el lado nativo: sin CORS ni bloqueo de contenido mixto (https://localhost -> http://servidor).
    CapacitorHttp: { enabled: true },
  },
  android: { allowMixedContent: false },
};

export default config;
