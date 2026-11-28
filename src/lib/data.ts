
// --- Type Definitions for the Front-End Application ---

export type User = {
  id: string;
  name: string;
  email: string;
  company: 'BT' | 'SC' | 'CM';
  role: 'admin' | 'user' | 'Etiquetas';
  createdAt: string;
};

export type Zone = {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  company: 'BT' | 'SC' | 'CM';
};

export type Product = {
  id?: string; // id puede ser opcional si el código es la clave
  code: string; // EAN or Serial
  sku: string;
  description: string;
  type: 'ean' | 'serie';
};

// --- Type Definitions for API Payloads and Reports ---

// Represents an aggregated EAN scan session for a user.
export type SessionEAN = {
    id: string;
    userId: string;
    userName: string;
    userCompany: 'BT' | 'SC' | 'CM';
    zoneId: string;
    zoneName: string;
    countNumber: number;
    syncDate: string; // ISO string or other date representation
    articles: {
        ean: string;
        sku: string;
        description: string;
        quantity: number;
    }[];
}

// Represents all scan records for a single, unique serial number.
export type ScanSeries = {
    id: string; // The serial number
    C1_Escaneos?: ScanEvent[];
    C2_Escaneos?: ScanEvent[];
    C3_Escaneos?: ScanEvent[];
}

export type ScanEvent = {
    userId: string;
    userName: string;
    userCompany: 'BT' | 'SC' | 'CM';
    zoneId: string;
    zoneName: string;
    scannedAt: string; // ISO string or other date representation
}

// Represents a row in the SKU summary report
export type SkuSummaryItem = {
    sku: string;
    description: string;
    isSerial: boolean;
    count1: number;
    count2: number;
    count3: number;
    finalCount: number; // Correctly aggregated final count
    total: number;
};

// Represents a row in the Series SKU summary report
export type SkuSummarySeriesItem = {
    sku: string;
    description: string;
    count1: number;
    count2: number;
    count3: number;
    total: number;
};
