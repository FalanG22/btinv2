
import { Suspense } from "react";
import PageHeader from "@/components/page-header";
import { EanCsvUpload } from "./ean-csv-upload";
import { EanArticlesTable } from "./ean-articles-table";
import { EanCsvInfoDialog } from "./ean-csv-info-dialog";
import { DeleteAllEanButton } from "./delete-all-ean-button";
import { EanArticleDialog } from "./ean-article-dialog";
import { getProductsPage } from "@/lib/actions";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

async function ArticlesList({
    search
}: {
    search?: string;
}) {
    const { products } = await getProductsPage({
        type: 'ean',
        search
    });
    
    return <EanArticlesTable data={products} />;
}

function ArticlesSkeleton() {
    return (
        <Card>
            <CardHeader>
                <Skeleton className="h-8 w-1/3" />
                <Skeleton className="h-4 w-2/3" />
            </CardHeader>
            <CardContent>
                <div className="space-y-2">
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                </div>
            </CardContent>
        </Card>
    );
}

export default function ArticlesEanPage({
  searchParams,
}: {
  searchParams?: {
    search?: string;
  };
}) {
    const search = searchParams?.search;

    return (
        <div className="grid flex-1 items-start gap-4 lg:gap-8">
            <PageHeader
                title="Maestro de Artículos EAN"
                description="Gestionar los artículos de tipo EAN (compartido entre empresas)."
            >
                <div className="flex items-center gap-2">
                    <EanArticleDialog />
                    <EanCsvUpload />
                    <EanCsvInfoDialog />
                    <DeleteAllEanButton disabled={false} />
                </div>
            </PageHeader>
            
            <Suspense fallback={<ArticlesSkeleton />}>
                <ArticlesList search={search} />
            </Suspense>
        </div>
    );
}
