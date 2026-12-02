import * as React from "react"
import { Progress as ProgressPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

function Progress({
  className,
  value,
  max = 100,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root>) {
  const normalizedMax = Number.isFinite(max) && max > 0 ? max : 100
  const normalizedValue = Number.isFinite(value) ? Math.min(Math.max(value ?? 0, 0), normalizedMax) : 0
  const percentage = (normalizedValue / normalizedMax) * 100

  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={normalizedValue}
      max={normalizedMax}
      className={cn("relative h-2 w-full overflow-hidden rounded-full bg-secondary", className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className="h-full w-full flex-1 bg-primary transition-transform duration-300 ease-out"
        style={{ transform: `translateX(-${100 - percentage}%)` }}
      />
    </ProgressPrimitive.Root>
  )
}

export { Progress }
