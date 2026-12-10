import { Bar } from "@/components/Skeleton";

export default function Loading() {
  return (
    <div className="container-page py-8 md:py-12" aria-busy="true" aria-label="Loading apartment">
      <Bar className="h-4 w-28" />
      <Bar className="mt-5 h-9 w-80 max-w-full md:h-10" />
      <Bar className="mt-3 h-4 w-60 max-w-full" />
      <div className="mt-6 grid gap-2 md:grid-cols-4 md:grid-rows-2">
        <Bar className="aspect-[4/3] w-full rounded-2xl md:col-span-2 md:row-span-2 md:aspect-auto md:h-full" />
        <Bar className="hidden aspect-[4/3] rounded-xl md:block" />
        <Bar className="hidden aspect-[4/3] rounded-xl md:block" />
        <Bar className="hidden aspect-[4/3] rounded-xl md:block" />
        <Bar className="hidden aspect-[4/3] rounded-xl md:block" />
      </div>
      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_380px]">
        <div className="space-y-3">
          <Bar className="h-6 w-48" />
          <Bar className="h-4 w-full" />
          <Bar className="h-4 w-11/12" />
          <Bar className="h-4 w-4/5" />
        </div>
        <Bar className="h-80 w-full rounded-2xl" />
      </div>
    </div>
  );
}
