import { cn } from '../lib/utils'

const markSizes = {
  sm: 'size-7 rounded-lg text-[11px]',
  md: 'size-10 rounded-xl text-sm',
  lg: 'size-12 rounded-2xl text-base',
  xl: 'size-16 rounded-[20px] text-xl',
}

export function ProjectMark({
  name,
  color,
  size = 'md',
  className,
}: {
  name: string
  color: string
  size?: keyof typeof markSizes
  className?: string
}) {
  const letter = (name.trim()[0] ?? 'P').toUpperCase()
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center font-extrabold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]',
        markSizes[size],
        className,
      )}
      style={{ backgroundColor: color }}
    >
      {letter}
    </span>
  )
}
