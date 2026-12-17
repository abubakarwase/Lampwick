import * as React from "react"
import { createPortal } from "react-dom"

export function HoverTip({
  label,
  children,
}: {
  label: string
  children: React.ReactElement<React.HTMLAttributes<HTMLElement>>
}) {
  const [pos, setPos] = React.useState<{ x: number; y: number } | null>(null)
  const timer = React.useRef<number | undefined>(undefined)

  React.useEffect(() => () => window.clearTimeout(timer.current), [])

  const onMouseEnter = (e: React.MouseEvent<HTMLElement>) => {
    children.props.onMouseEnter?.(e)
    const el = e.currentTarget
    const clipped =
      el.scrollWidth > el.clientWidth + 1 ||
      el.scrollHeight > el.clientHeight + 1
    if (!clipped) return
    timer.current = window.setTimeout(() => {
      const r = el.getBoundingClientRect()
      setPos({ x: r.left, y: r.bottom + 6 })
    }, 350)
  }

  const onMouseLeave = (e: React.MouseEvent<HTMLElement>) => {
    children.props.onMouseLeave?.(e)
    window.clearTimeout(timer.current)
    setPos(null)
  }

  return (
    <>
      {React.cloneElement(children, { onMouseEnter, onMouseLeave })}
      {pos &&
        createPortal(
          <div
            role="tooltip"
            className="pointer-events-none fixed z-[1000] max-w-[320px] rounded-md bg-[#1F1F23] px-[10px] py-[6px] text-[12px] leading-[1.4] text-white shadow-md"
            style={{
              left: Math.max(8, Math.min(pos.x, window.innerWidth - 328)),
              top: pos.y,
            }}
          >
            {label}
          </div>,
          document.body
        )}
    </>
  )
}
