"use client"

import { useState, type ReactNode } from "react"
import { ChevronDown, SlidersHorizontal } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * Phones: content collapses behind a full-width toggle (closed by default) to keep lists
 * above the fold. From sm up it is always shown and the toggle disappears.
 */
export function MobileFold({ label = "Filters", summary, children }: { label?: string; summary?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full items-center gap-2 rounded-lg border bg-white px-4 text-sm font-medium text-gray-900 sm:hidden"
      >
        <SlidersHorizontal className="h-4 w-4 text-muted-foreground" />
        {label}
        {summary && <span className="min-w-0 truncate font-normal text-muted-foreground">{summary}</span>}
        <ChevronDown className={cn("ml-auto h-4 w-4 shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      <div className={cn(open ? "mt-3" : "max-sm:hidden")}>{children}</div>
    </div>
  )
}
