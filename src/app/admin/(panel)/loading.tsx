import { Bar } from "@/components/Skeleton";

export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <Bar className="h-8 w-56" />
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Bar key={i} className="h-24 rounded-xl" />)}
      </div>
      <Bar className="mt-6 h-64 w-full rounded-xl" />
    </div>
  );
}
