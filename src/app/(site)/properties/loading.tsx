import { Bar, CardGridSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <div className="container-page py-10 md:py-14" aria-busy="true" aria-label="Loading apartments">
      <Bar className="h-4 w-28" />
      <Bar className="mt-3 h-10 w-72 max-w-full md:h-14" />
      <Bar className="mt-4 h-4 w-80 max-w-full" />
      <CardGridSkeleton />
    </div>
  );
}
