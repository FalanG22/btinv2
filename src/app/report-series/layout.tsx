import AppLayout from "@/components/layout/app-layout";

export default function ReportSeriesLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return <AppLayout>{children}</AppLayout>;
}
