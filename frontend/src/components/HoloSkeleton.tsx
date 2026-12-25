export function HoloSkeleton({ className = '', lines = 3 }: { className?: string; lines?: number }) {
  return (
    <div className={`holo-skeleton flex flex-col gap-2 p-3 ${className}`} aria-hidden>
      {Array.from({ length: lines }).map((_, i) => (
        <div
          key={i}
          className="h-3 rounded-full bg-holo/10"
          style={{ width: `${100 - ((i * 23) % 45)}%` }}
        />
      ))}
    </div>
  )
}
