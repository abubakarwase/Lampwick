import * as React from "react"
import { cn } from "cn"

export interface SliderProps
  extends Omit<
    React.ComponentProps<"input">,
    "type" | "value" | "defaultValue" | "onChange"
  > {
  value?: number | readonly number[]
  defaultValue?: number | readonly number[]
  min?: number
  max?: number
  step?: number
  onValueChange?: (value: number[]) => void
}

function toSingleValue(
  value: number | readonly number[] | undefined,
  fallback: number
): number {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (Array.isArray(value) && typeof value[0] === "number") return value[0]
  return fallback
}

function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  step = 1,
  disabled,
  onValueChange,
  ...props
}: SliderProps) {
  const [uncontrolled, setUncontrolled] = React.useState(() =>
    toSingleValue(defaultValue, min)
  )
  const current = value !== undefined ? toSingleValue(value, min) : uncontrolled
  const span = max - min
  const pct =
    span > 0 ? Math.max(0, Math.min(100, ((current - min) / span) * 100)) : 0

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Number(e.target.value)
    if (!Number.isFinite(next)) return
    if (value === undefined) {
      setUncontrolled(next)
    }
    onValueChange?.([next])
  }

  return (
    <div
      data-slot="slider"
      data-disabled={disabled ? "" : undefined}
      className={cn(
        "relative flex h-5 w-full touch-none items-center select-none data-disabled:opacity-50",
        className
      )}
    >
      <div
        data-slot="slider-track"
        className="relative h-1 w-full overflow-hidden rounded-full bg-[#E6E6EA]"
      >
        <div
          data-slot="slider-range"
          className="h-full bg-[#0F766E]"
          style={{ width: `${pct}%` }}
        />
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={current}
        disabled={disabled}
        onChange={handleChange}
        className="peer absolute inset-0 m-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        {...props}
      />
      <div
        data-slot="slider-thumb"
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 size-4 -translate-y-1/2 rounded-full border border-[#C9CACF] bg-white shadow-none peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#0F766E]"
        style={{ left: `calc(${pct}% - ${(pct / 100) * 16}px)` }}
      />
    </div>
  )
}

export { Slider }
