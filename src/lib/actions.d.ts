
// This file is to provide types for the actions, as they are now simulated
// and don't have a direct database-driven return type.

export type CountsReportItem = {
    key: string;
    ean: string;
    sku: string;
    description: string;
    zoneName: string;
    qty_c1: number;
    qty_c2: number;
    qty_c3: number;
};
