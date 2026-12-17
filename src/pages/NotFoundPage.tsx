import { Link } from 'react-router-dom'
import { ArrowLeft, Compass, LayoutGrid } from 'lucide-react'
import { Button } from '../components/ui'

export function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-lg animate-fade-up flex-col items-center py-16 text-center sm:py-24">
      <div className="relative">
        <div className="flex size-20 items-center justify-center rounded-[26px] bg-white text-brand-600 shadow-card">
          <Compass className="size-9" />
        </div>
        <span className="absolute -right-3 -top-2 rounded-full bg-accent-400 px-2 py-0.5 text-[10px] font-extrabold text-sidebar">
          404
        </span>
      </div>
      <p className="mt-7 text-[11px] font-extrabold uppercase tracking-[0.16em] text-brand-600">Page not found</p>
      <h1 className="mt-2 text-balance text-[30px] font-extrabold leading-[1.1] tracking-[-0.035em] text-ink sm:text-[36px]">
        This page took a detour
      </h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-muted">
        The link may be broken or the page may have moved. Let’s get you back to the work that matters.
      </p>
      <div className="mt-7 flex flex-wrap justify-center gap-2.5">
        <Link to="/">
          <Button>
            <ArrowLeft className="size-4" /> Back to My Work
          </Button>
        </Link>
        <Link to="/projects">
          <Button variant="secondary">
            <LayoutGrid className="size-4" /> Browse projects
          </Button>
        </Link>
      </div>
    </div>
  )
}
