
import { Suspense } from "react";
import PageHeader from "@/components/page-header";
import { SeriesCsvUpload } from "./series-csv-upload";
import { SeriesArticlesTable } from "./series-articles-table";
import { SeriesCsvInfoDialog } from "./series-csv-info-dialog";
import { DeleteAllSeriesButton } from "./delete-all-series-button";
import { SeriesArticleDialog } from "./series-article-dialog";
import { getProductsPage } from "@/lib/actions";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";


async function ArticlesList({
    search
}: {
    search?: string;
}) {
    const { products } = await getProductsPage({
        type: 'serie',
        search
    });
    
    return <SeriesArticlesTable data={products} />;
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

export default function ArticlesSeriesPage({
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
                title="Maestro de Artículos por Serie"
                description="Gestionar los artículos de tipo Serie (compartido entre empresas)."
            >
                <div className="flex items-center gap-2">
                    <SeriesArticleDialog />
                    <SeriesCsvUpload />
                    <SeriesCsvInfoDialog />
                    <DeleteAllSeriesButton disabled={false} />
                </div>
            </PageHeader>
            
            <Suspense fallback={<ArticlesSkeleton />}>
                <ArticlesList search={search} />
            </Suspense>
        </div>
    );
}
