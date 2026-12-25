export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-slate-200/80 ${className}`} aria-hidden="true" />;
}

export function PageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading page">
      <SkeletonBlock className="h-16 w-full rounded-xl" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <SkeletonBlock className="h-28 rounded-xl" />
        <SkeletonBlock className="h-28 rounded-xl" />
        <SkeletonBlock className="h-28 rounded-xl" />
        <SkeletonBlock className="h-28 rounded-xl" />
      </div>
      <SkeletonBlock className="h-64 w-full rounded-xl" />
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
      <SkeletonBlock className="h-[74px] w-full rounded-xl" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-[118px] rounded-xl" />
        ))}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-[92px] rounded-xl" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <SkeletonBlock className="lg:col-span-2 h-[320px] rounded-xl" />
        <SkeletonBlock className="h-[320px] rounded-xl" />
      </div>
    </div>
  );
}

export function ChartSkeleton({ heightClass = 'h-64' }: { heightClass?: string }) {
  return (
    <div className={`${heightClass} w-full flex flex-col justify-end gap-2 p-2`} aria-busy="true" aria-label="Loading chart">
      <div className="flex items-end gap-2 h-full">
        <SkeletonBlock className="flex-1 h-[38%]" />
        <SkeletonBlock className="flex-1 h-[62%]" />
        <SkeletonBlock className="flex-1 h-[50%]" />
        <SkeletonBlock className="flex-1 h-[84%]" />
        <SkeletonBlock className="flex-1 h-[66%]" />
        <SkeletonBlock className="flex-1 h-[45%]" />
        <SkeletonBlock className="flex-1 h-[74%]" />
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 6, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="p-4 space-y-3" aria-busy="true" aria-label="Loading table rows">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: cols }).map((__, c) => (
            <SkeletonBlock key={c} className="h-5" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function CardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" aria-busy="true" aria-label="Loading cards">
      {Array.from({ length: count }).map((_, i) => (
        <SkeletonBlock key={i} className="h-48 rounded-xl" />
      ))}
    </div>
  );
}

export function ChatSkeleton() {
  return (
    <div className="space-y-4 p-4" aria-busy="true" aria-label="Loading conversation">
      <SkeletonBlock className="h-14 w-3/4 rounded-2xl" />
      <SkeletonBlock className="h-12 w-2/3 ml-auto rounded-2xl" />
      <SkeletonBlock className="h-16 w-4/5 rounded-2xl" />
      <SkeletonBlock className="h-12 w-1/2 ml-auto rounded-2xl" />
    </div>
  );
}

export function InlineErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <span>{message}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="px-3.5 py-1.5 rounded-lg bg-rose-700 text-white text-xs font-medium hover:bg-rose-800 self-start sm:self-auto shrink-0"
        >
          Retry
        </button>
      )}
    </div>
  );
}
