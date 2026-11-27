import AppLayout from "@/components/layout/app-layout";

export default function EanMpLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return <AppLayout>{children}</AppLayout>;
}
