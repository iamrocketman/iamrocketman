import { Bar } from "@/components/Skeleton";

// Shown the moment a header link is clicked, while the next page renders on the server,
// so navigation responds instantly instead of appearing frozen.
export default function Loading() {
  return (
    <div className="container-page py-10 md:py-14" aria-busy="true" aria-label="Loading">
      <Bar className="h-4 w-28" />
      <Bar className="mt-3 h-10 w-72 max-w-full md:h-14" />
      <Bar className="mt-4 h-4 w-96 max-w-full" />
      <Bar className="mt-10 h-64 w-full rounded-2xl" />
    </div>
  );
}
