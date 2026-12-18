"use client"

import { useState, useRef, useEffect } from "react"
import { ChevronDown, Globe } from "lucide-react"

export interface CountryFlagOption {
  value: string
  code: string
  label: string
}

export function CountryFlag({ code, className = "w-5 h-3.5 rounded-[2px] object-cover shrink-0 shadow-2xs" }: { code: string; className?: string }) {
  const iso = String(code || "us").trim().toLowerCase()
  if (iso === "other" || iso === "all") {
    return <Globe className="w-4 h-3.5 text-amber-700 shrink-0" />
  }
  return (
    <img
      src={`https://flagcdn.com/w40/${iso}.png`}
      alt={iso.toUpperCase()}
      width={20}
      height={14}
      loading="lazy"
      className={className}
    />
  )
}

export default function CountryFlagSelect({
  options,
  value,
  onChange,
  ariaLabel,
  buttonClassName = "",
  menuPlacement = "bottom",
  searchable = false,
  searchPlaceholder = "Search country...",
}: {
  options: CountryFlagOption[]
  value: string
  onChange: (value: string, option: CountryFlagOption) => void
  ariaLabel?: string
  buttonClassName?: string
  menuPlacement?: "top" | "bottom"
  searchable?: boolean
  searchPlaceholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const containerRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const active = options.find((o) => o.value === value) || options[0]
  const filteredOptions = searchable && query.trim()
    ? options.filter((o) => {
        const q = query.trim().toLowerCase()
        return o.label.toLowerCase().includes(q) || o.code.toLowerCase().includes(q)
      })
    : options
  const fallbackOption = options.find((o) => o.code === "other" || o.value === "other")
  const showingWorldwideFallback = Boolean(searchable && query.trim() && filteredOptions.length === 0 && fallbackOption)
  const displayOptions = showingWorldwideFallback && fallbackOption ? [fallbackOption] : filteredOptions

  useEffect(() => {
    if (open && searchable) {
      setTimeout(() => searchRef.current?.focus(), 20)
    } else if (!open) {
      setQuery("")
    }
  }, [open, searchable])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((p) => !p)}
        className={`flex items-center justify-between gap-2 cursor-pointer focus:outline-none ${buttonClassName}`}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          {active && <CountryFlag code={active.code} />}
          <span className="truncate">{active?.label}</span>
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          className={`absolute z-50 left-0 min-w-full w-max max-h-64 overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-xl py-1 ${
            menuPlacement === "top" ? "bottom-full mb-1.5" : "top-full mt-1.5"
          }`}
        >
          {searchable && (
            <div className="sticky top-0 bg-white px-2 pt-1.5 pb-1.5 border-b border-slate-100">
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                placeholder={searchPlaceholder}
                className="w-full px-2.5 py-1.5 text-xs font-jakarta rounded-lg border border-slate-200 focus:outline-none focus:border-petha-amber"
              />
            </div>
          )}
          {showingWorldwideFallback && (
            <div className="px-3 pt-2 pb-1 text-[11px] text-slate-500 font-jakarta">
              Country not listed — select Worldwide:
            </div>
          )}
          {displayOptions.length === 0 ? (
            <div className="px-3 py-2 text-xs text-slate-400 font-jakarta">No match</div>
          ) : (
            displayOptions.map((opt) => {
              const isSelected = opt.value === active?.value
              return (
                <button
                  key={`${opt.code}-${opt.value}`}
                  type="button"
                  onClick={() => {
                    onChange(opt.value, opt)
                    setOpen(false)
                  }}
                  className={`w-full px-3 py-2 text-left text-xs font-jakarta flex items-center gap-2.5 transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-amber-50 text-amber-950 font-bold"
                      : "text-slate-700 hover:bg-slate-50 font-medium"
                  }`}
                >
                  <CountryFlag code={opt.code} />
                  <span className="whitespace-nowrap">{opt.label}</span>
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
