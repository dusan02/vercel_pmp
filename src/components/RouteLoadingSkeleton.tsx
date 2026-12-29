interface RouteLoadingSkeletonProps {
  variant?: 'grid' | 'table' | 'cards' | 'brief';
}

/**
 * Shared instant route-transition skeleton matching the unified
 * max-w-screen-2xl container so switching tabs feels immediate with zero
 * horizontal width jump.
 */
export function RouteLoadingSkeleton({ variant = 'table' }: RouteLoadingSkeletonProps) {
  return (
    <main className="min-h-screen bg-white dark:bg-slate-900">
      <div className="max-w-screen-2xl mx-auto px-3 sm:px-6 py-5 sm:py-6 animate-pulse">
        {/* Heading block */}
        <div className="mb-5 space-y-2">
          <div className="h-8 w-64 bg-slate-200 dark:bg-slate-800 rounded-lg" />
          <div className="h-4 w-96 max-w-full bg-slate-100 dark:bg-slate-800/70 rounded" />
        </div>

        {variant === 'grid' && (
          <div className="space-y-4">
            <div className="h-24 bg-slate-100 dark:bg-slate-800/60 rounded-2xl border border-slate-200/80 dark:border-slate-800" />
            <div className="bg-slate-100/80 dark:bg-slate-900/70 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5">
              <div className="h-5 w-40 bg-slate-200 dark:bg-slate-800 rounded mb-4" />
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2.5 sm:gap-3">
                {Array.from({ length: 24 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-28 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80"
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {variant === 'brief' && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-24 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-800"
                />
              ))}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="h-80 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-800" />
              <div className="h-80 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-800" />
            </div>
          </div>
        )}

        {variant === 'cards' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="h-28 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-800"
                />
              ))}
            </div>
            <div className="h-72 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-800" />
          </div>
        )}

        {variant === 'table' && (
          <div className="space-y-3">
            <div className="h-11 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-800" />
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
              {Array.from({ length: 10 }).map((_, i) => (
                <div
                  key={i}
                  className="h-12 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 flex items-center px-4 gap-4"
                >
                  <div className="h-4 w-16 bg-slate-200 dark:bg-slate-800 rounded" />
                  <div className="h-4 w-40 bg-slate-100 dark:bg-slate-800/70 rounded" />
                  <div className="ml-auto h-4 w-20 bg-slate-200 dark:bg-slate-800 rounded" />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
