'use client'

import { useState, useTransition } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { FormDatePicker } from '@/components/ui/form-date-picker'
import { Search, X } from 'lucide-react'
import { format } from 'date-fns'
import { filterDayToCalendarDate, parseFilterDay } from '@/lib/vendor/date-windows'

export function BookingFilters() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()

  const [search, setSearch] = useState(searchParams.get('search') || '')
  const [status, setStatus] = useState(searchParams.get('status') || 'all')
  const [sortBy, setSortBy] = useState(searchParams.get('sortBy') || 'newest')
  // The URL holds Dubai calendar days; the picker wants local midnight of the same day.
  const [startDate, setStartDate] = useState<Date | undefined>(
    filterDayToCalendarDate(parseFilterDay(searchParams.get('startDate')))
  )
  const [endDate, setEndDate] = useState<Date | undefined>(
    filterDayToCalendarDate(parseFilterDay(searchParams.get('endDate')))
  )

  const handleApplyFilters = () => {
    const params = new URLSearchParams()

    if (search) params.set('search', search)
    if (status !== 'all') params.set('status', status)
    if (sortBy !== 'newest') params.set('sortBy', sortBy)
    // Plain calendar days. An ISO instant here would be the viewer's local midnight,
    // which the server then read on its own clock (vendor audit #12).
    if (startDate) params.set('startDate', format(startDate, 'yyyy-MM-dd'))
    if (endDate) params.set('endDate', format(endDate, 'yyyy-MM-dd'))

    startTransition(() => {
      router.push(`/vendor/bookings?${params.toString()}`)
    })
  }

  const handleClearFilters = () => {
    setSearch('')
    setStatus('all')
    setSortBy('newest')
    setStartDate(undefined)
    setEndDate(undefined)

    startTransition(() => {
      router.push('/vendor/bookings')
    })
  }

  const hasActiveFilters = search || status !== 'all' || sortBy !== 'newest' || startDate || endDate

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {/* Search */}
        <div className="space-y-2">
          <Label htmlFor="search">Search</Label>
          <div className="relative">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              id="search"
              placeholder="Trip # or customer"
              className="pl-8"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleApplyFilters()}
            />
          </div>
        </div>

        {/* Status Filter */}
        <div className="space-y-2">
          <Label htmlFor="status">Status</Label>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger id="status">
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="accepted">Accepted</SelectItem>
              <SelectItem value="in_progress">In Progress</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Sort By */}
        <div className="space-y-2">
          <Label htmlFor="sortBy">Sort By</Label>
          <Select value={sortBy} onValueChange={setSortBy}>
            <SelectTrigger id="sortBy">
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Newest First</SelectItem>
              <SelectItem value="oldest">Oldest First</SelectItem>
              <SelectItem value="pickup_asc">Pickup Date (Asc)</SelectItem>
              <SelectItem value="pickup_desc">Pickup Date (Desc)</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Date Range */}
        <div className="space-y-2">
          <Label>Pickup Date Range</Label>
          <div className="flex gap-2">
            <FormDatePicker
              value={startDate}
              onChange={setStartDate}
              placeholder="From"
              dateFormat="MMM dd"
              className="flex-1"
            />
            <FormDatePicker
              value={endDate}
              onChange={setEndDate}
              placeholder="To"
              dateFormat="MMM dd"
              className="flex-1"
            />
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex gap-2">
        <Button onClick={handleApplyFilters} size="sm" disabled={isPending}>
          <Search className="mr-2 h-4 w-4" />
          Apply Filters
        </Button>
        {hasActiveFilters && (
          <Button onClick={handleClearFilters} variant="outline" size="sm" disabled={isPending}>
            <X className="mr-2 h-4 w-4" />
            Clear Filters
          </Button>
        )}
      </div>
    </div>
  )
}
