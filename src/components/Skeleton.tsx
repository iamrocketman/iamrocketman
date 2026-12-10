// Placeholder blocks shown while a page's data loads (see the loading.tsx files).
export function Bar({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-charcoal/10 ${className}`} />;
}

export function CardGridSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <Bar className="aspect-[4/3] w-full rounded-2xl" />
          <Bar className="mt-4 h-5 w-2/3" />
          <Bar className="mt-2 h-4 w-1/2" />
        </div>
      ))}
    </div>
  );
}
