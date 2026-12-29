'use client'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { RevenueSource } from '@/lib/dashboard/revenue-range'

interface RevenueSourceSelectProps {
  source: RevenueSource
  disabled: boolean
  onChange: (source: RevenueSource) => void
}

const SOURCE_OPTIONS: Array<{ value: RevenueSource; label: string }> = [
  { value: 'all', label: 'All bookings' },
  { value: 'customer', label: 'Customer' },
  { value: 'business', label: 'Business' },
]

export function RevenueSourceSelect({ source, disabled, onChange }: RevenueSourceSelectProps) {
  const handleChange = (value: string) => {
    if (value !== source) onChange(value as RevenueSource)
  }

  return (
    <Select value={source} onValueChange={handleChange} disabled={disabled}>
      <SelectTrigger className="h-8 w-[140px] text-xs" aria-label="Revenue source">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {SOURCE_OPTIONS.map((option) => (
          <SelectItem key={option.value} value={option.value} className="text-xs">
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
