'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  bookingToday,
  getBookingTimezone,
  startOfBookingMonthUtc,
} from '@/lib/utils/timezone'
import {
  resolveRevenueRange,
  buildBuckets,
  toUtcBounds,
  bucketKeyForDubaiDay,
  dubaiDayFromIso,
  presetForPeriod,
  type RevenueRangeInput,
} from '@/lib/dashboard/revenue-range'
import {
  activityTypeForNotification,
  buildBookingPipeline,
  driverCompletionRate,
  newestFirst,
  type ActivityType,
  type BookingPipeline,
} from '@/lib/vendor/dashboard/metrics'

/** Truthy ids only, typed as strings for `.in()`. */
function ids(values: (string | null)[]): string[] {
  return values.filter((v): v is string => Boolean(v))
}

export type PeriodType = 'daily' | 'weekly' | 'monthly'

/**
 * Accepts the legacy `PeriodType` (from the Daily/Weekly/Monthly buttons) or a
 * `RevenueRangeInput` (from the Custom calendar), normalising both to the input
 * shape the pure range engine understands.
 */
function normalizeTrendInput(input: RevenueRangeInput | PeriodType): RevenueRangeInput {
  if (typeof input === 'string') return { preset: presetForPeriod(input) }
  return input
}

export interface VendorDashboardStats {
  totalVehicles: number
  totalDrivers: number
  monthlyRevenue: number
  averageRating: number
  hasRatings: boolean
}

export interface BusinessActivity {
  id: string
  action: string
  details: string
  time: string
  type: ActivityType
}

export async function getVendorDashboardStats(): Promise<VendorDashboardStats> {
  const supabase = await createClient()
  const adminClient = createAdminClient()

  // Get current user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { totalVehicles: 0, totalDrivers: 0, monthlyRevenue: 0, averageRating: 0, hasRatings: false }
  }

  // Get vendor application
  const { data: vendorApp } = await supabase
    .from('vendor_applications')
    .select('id')
    .eq('user_id', user.id)
    .single()

  if (!vendorApp) {
    return { totalVehicles: 0, totalDrivers: 0, monthlyRevenue: 0, averageRating: 0, hasRatings: false }
  }

  // 1. Count total vehicles
  const { count: vehicleCount } = await supabase
    .from('vehicles')
    .select('*', { count: 'exact', head: true })
    .eq('business_id', vendorApp.id)

  // 2. Count total active drivers
  const { count: driverCount } = await supabase
    .from('vendor_drivers')
    .select('*', { count: 'exact', head: true })
    .eq('vendor_id', vendorApp.id)
    .eq('is_active', true)

  // 3. Calculate this month's revenue from completed bookings.
  // A Dubai month, not the server's: on Vercel the old local boundary was
  // 04:00 Dubai on the 1st, so early work on the 1st counted last month.
  const startOfMonth = startOfBookingMonthUtc()

  // Get all completed booking assignments for this vendor this month
  const { data: completedAssignments } = await adminClient
    .from('booking_assignments')
    .select('booking_id, business_booking_id, completed_at')
    .eq('vendor_id', vendorApp.id)
    .eq('status', 'completed')
    .gte('completed_at', startOfMonth.toISOString())

  let monthlyRevenue = 0

  if (completedAssignments && completedAssignments.length > 0) {
    // Fetch revenue from both customer and business bookings
    const customerBookingIds = ids(completedAssignments.map(a => a.booking_id))

    const businessBookingIds = ids(completedAssignments.map(a => a.business_booking_id))

    // Get customer booking totals
    if (customerBookingIds.length > 0) {
      const { data: customerBookings } = await adminClient
        .from('bookings')
        .select('total_price')
        .in('id', customerBookingIds)

      if (customerBookings) {
        monthlyRevenue += customerBookings.reduce((sum, b) => sum + Number(b.total_price || 0), 0)
      }
    }

    // Get business booking totals
    if (businessBookingIds.length > 0) {
      const { data: businessBookings } = await adminClient
        .from('business_bookings')
        .select('total_price')
        .in('id', businessBookingIds)

      if (businessBookings) {
        monthlyRevenue += businessBookings.reduce((sum, b) => sum + Number(b.total_price || 0), 0)
      }
    }
  }

  // 4. Calculate average rating from reviews
  // Get all booking IDs for this vendor (completed only)
  const { data: allCompletedAssignments } = await adminClient
    .from('booking_assignments')
    .select('booking_id')
    .eq('vendor_id', vendorApp.id)
    .eq('status', 'completed')
    .not('booking_id', 'is', null)

  let averageRating = 0
  let hasRatings = false

  if (allCompletedAssignments && allCompletedAssignments.length > 0) {
    const bookingIds = ids(allCompletedAssignments.map(a => a.booking_id))

    if (bookingIds.length > 0) {
      const { data: reviews } = await adminClient
        .from('reviews')
        .select('rating')
        .in('booking_id', bookingIds)

      if (reviews && reviews.length > 0) {
        const totalRating = reviews.reduce((sum, r) => sum + r.rating, 0)
        averageRating = totalRating / reviews.length
        hasRatings = true
      }
    }
  }

  return {
    totalVehicles: vehicleCount || 0,
    totalDrivers: driverCount || 0,
    monthlyRevenue: Math.round(monthlyRevenue * 100) / 100, // Round to 2 decimals
    averageRating: Math.round(averageRating * 10) / 10, // Round to 1 decimal
    hasRatings
  }
}

export async function getRecentBusinessActivities(): Promise<BusinessActivity[]> {
  const supabase = await createClient()
  const adminClient = createAdminClient()

  // Get current user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return []
  }

  // Get vendor application
  const { data: vendorApp } = await supabase
    .from('vendor_applications')
    .select('id, updated_at')
    .eq('user_id', user.id)
    .single()

  if (!vendorApp) {
    return []
  }

  // `at` is kept until the end so the list can be ordered by real time, then formatted.
  const activities: Array<Omit<BusinessActivity, 'time'> & { at: string }> = []

  // Get recent notifications (if vendor has any)
  const { data: notifications } = await supabase
    .from('notifications')
    .select('id, type, title, message, created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(3)

  if (notifications) {
    notifications.forEach(n => {
      activities.push({
        id: n.id,
        action: n.title,
        details: n.message,
        at: n.created_at ?? new Date(0).toISOString(),
        type: activityTypeForNotification(n.type),
      })
    })
  }

  // Get recent vehicle additions (last 7 days)
  const sevenDaysAgo = new Date()
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7)

  const { data: recentVehicles } = await supabase
    .from('vehicles')
    .select('id, make, model, created_at')
    .eq('business_id', vendorApp.id)
    .gte('created_at', sevenDaysAgo.toISOString())
    .order('created_at', { ascending: false })
    .limit(2)

  if (recentVehicles) {
    recentVehicles.forEach(v => {
      activities.push({
        id: v.id,
        action: 'New vehicle added',
        details: `${v.make} ${v.model} added to fleet`,
        at: v.created_at,
        type: 'vehicle'
      })
    })
  }

  // Get recent driver additions (last 7 days)
  const { data: recentDrivers } = await supabase
    .from('vendor_drivers')
    .select('id, first_name, last_name, created_at')
    .eq('vendor_id', vendorApp.id)
    .gte('created_at', sevenDaysAgo.toISOString())
    .order('created_at', { ascending: false })
    .limit(2)

  if (recentDrivers) {
    recentDrivers.forEach(d => {
      activities.push({
        id: d.id,
        action: 'New driver added',
        details: `${d.first_name} ${d.last_name} joined the team`,
        at: d.created_at ?? new Date(0).toISOString(),
        type: 'driver'
      })
    })
  }

  // Get weekly booking milestone (if significant)
  const startOfWeek = new Date()
  startOfWeek.setDate(startOfWeek.getDate() - 7)

  const { count: weeklyCompletions } = await adminClient
    .from('booking_assignments')
    .select('*', { count: 'exact', head: true })
    .eq('vendor_id', vendorApp.id)
    .eq('status', 'completed')
    .gte('completed_at', startOfWeek.toISOString())

  if (weeklyCompletions && weeklyCompletions > 0) {
    activities.push({
      id: 'weekly-milestone',
      action: 'Weekly bookings completed',
      details: `${weeklyCompletions} booking${weeklyCompletions > 1 ? 's' : ''} completed this week`,
      at: startOfWeek.toISOString(),
      type: 'milestone'
    })
  }

  // Newest first, then the five most recent. The old comparator returned 0, so the list
  // came out in query order (notifications, vehicles, drivers) whatever their dates.
  return newestFirst(activities)
    .slice(0, 5)
    .map(({ at, ...activity }) => ({ ...activity, time: formatTimeAgo(new Date(at)) }))
}

function formatTimeAgo(date: Date): string {
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffMins = Math.floor(diffMs / 60000)
  const diffHours = Math.floor(diffMs / 3600000)
  const diffDays = Math.floor(diffMs / 86400000)

  if (diffMins < 60) {
    return `${diffMins} minute${diffMins !== 1 ? 's' : ''} ago`
  } else if (diffHours < 24) {
    return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`
  } else {
    return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`
  }
}

export interface DriverPerformanceData {
  driverId: string
  driverName: string
  completedBookings: number
  completionRate: number
  averageRating: number
  hasRatings: boolean
}

export async function getVendorRevenueTrend(
  input: RevenueRangeInput | PeriodType = 'daily'
): Promise<Array<{ date: string; label: string; revenue: number }>> {
  const supabase = await createClient()
  const adminClient = createAdminClient()

  // Get current user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return []
  }

  // Get vendor application
  const { data: vendorApp } = await supabase
    .from('vendor_applications')
    .select('id')
    .eq('user_id', user.id)
    .single()

  if (!vendorApp) {
    return []
  }

  // Resolve the requested preset or custom range into concrete Dubai-day bounds.
  const range = resolveRevenueRange(normalizeTrendInput(input), bookingToday())
  const buckets = buildBuckets(range)
  const { fromUtc, toUtcExclusive } = toUtcBounds(range)

  // Completed assignments for this vendor within the range (DB-level filter).
  const { data: completedAssignments } = await adminClient
    .from('booking_assignments')
    .select('booking_id, business_booking_id, completed_at')
    .eq('vendor_id', vendorApp.id)
    .eq('status', 'completed')
    .gte('completed_at', fromUtc.toISOString())
    .lt('completed_at', toUtcExclusive.toISOString())

  // buildBuckets yields every bucket (incl. empty ones), so bars still render
  // for a range with no completed work.
  if (!completedAssignments || completedAssignments.length === 0) {
    return buckets.map(({ date, label }) => ({ date, label, revenue: 0 }))
  }

  // Fetch booking amounts
  const customerBookingIds = ids(completedAssignments.map(a => a.booking_id))
  const businessBookingIds = ids(completedAssignments.map(a => a.business_booking_id))

  const bookingAmounts: Map<string, { amount: number; date: string }> = new Map()

  if (customerBookingIds.length > 0) {
    const { data: customerBookings } = await adminClient
      .from('bookings')
      .select('id, total_price')
      .in('id', customerBookingIds)

    customerBookings?.forEach(b => {
      const assignment = completedAssignments.find(a => a.booking_id === b.id)
      if (assignment?.completed_at) {
        bookingAmounts.set(b.id, {
          amount: Number(b.total_price || 0),
          date: assignment.completed_at
        })
      }
    })
  }

  if (businessBookingIds.length > 0) {
    const { data: businessBookings } = await adminClient
      .from('business_bookings')
      .select('id, total_price')
      .in('id', businessBookingIds)

    businessBookings?.forEach(b => {
      const assignment = completedAssignments.find(a => a.business_booking_id === b.id)
      if (assignment?.completed_at) {
        bookingAmounts.set(b.id, {
          amount: Number(b.total_price || 0),
          date: assignment.completed_at
        })
      }
    })
  }

  // Aggregate amounts into buckets, keyed by the Dubai day of `completed_at`.
  const totalsByBucket = new Map<string, number>()
  for (const { amount, date } of Array.from(bookingAmounts.values())) {
    const key = bucketKeyForDubaiDay(dubaiDayFromIso(date), range.bucket)
    totalsByBucket.set(key, (totalsByBucket.get(key) ?? 0) + amount)
  }

  return buckets.map(({ key, date, label }) => ({
    date,
    label,
    revenue: totalsByBucket.get(key) ?? 0,
  }))
}

/**
 * Current distribution of the vendor's assigned jobs by status. The vendor's
 * real workflow (accept → dispatch → complete). `pending` is the actionable
 * queue; an offer whose pickup has passed is `expired` (it can only be rejected);
 * `rejected` is folded into `cancelled` as terminal noise.
 */
export async function getVendorBookingPipeline(): Promise<BookingPipeline> {
  const empty: BookingPipeline = { pending: 0, expired: 0, upcoming: 0, completed: 0, cancelled: 0 }

  const supabase = await createClient()
  const adminClient = createAdminClient()

  // Get current user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return empty
  }

  // Get vendor application
  const { data: vendorApp } = await supabase
    .from('vendor_applications')
    .select('id')
    .eq('user_id', user.id)
    .single()

  if (!vendorApp) {
    return empty
  }

  const { data: assignments, error } = await adminClient
    .from('booking_assignments')
    .select('status, booking_id, business_booking_id')
    .eq('vendor_id', vendorApp.id)

  if (error) {
    console.error('Vendor pipeline: assignments query failed', error)
    return empty
  }

  const rows = assignments ?? []

  // Only a pending offer needs its pickup time, to tell open from expired.
  const pending = rows.filter((a) => a.status === 'pending')
  const pickups = new Map<string, string>()
  const customerIds = ids(pending.map((a) => a.booking_id))
  const businessIds = ids(pending.map((a) => a.business_booking_id))

  if (customerIds.length > 0) {
    const { data, error: pickupError } = await adminClient
      .from('bookings')
      .select('id, pickup_datetime')
      .in('id', customerIds)
    if (pickupError) console.error('Vendor pipeline: bookings pickup query failed', pickupError)
    for (const b of data ?? []) pickups.set(b.id, b.pickup_datetime)
  }
  if (businessIds.length > 0) {
    const { data, error: pickupError } = await adminClient
      .from('business_bookings')
      .select('id, pickup_datetime')
      .in('id', businessIds)
    if (pickupError) console.error('Vendor pipeline: business_bookings pickup query failed', pickupError)
    for (const b of data ?? []) pickups.set(b.id, b.pickup_datetime)
  }

  return buildBookingPipeline(
    rows.map((a) => ({
      status: a.status,
      // Unknown pickup counts as reached, the same as acceptAndAssignResources.
      pickupDatetime: pickups.get(a.booking_id ?? a.business_booking_id ?? '') ?? null,
    })),
    Date.now()
  )
}

/**
 * Driver performance for the dashboard. It used to also build six months of revenue and
 * booking counts (up to 18 queries) that no page displayed; the revenue chart has its own
 * action, getVendorRevenueTrend.
 */
export async function getAnalyticsData(): Promise<{
  driverPerformance: DriverPerformanceData[]
}> {
  const supabase = await createClient()
  const adminClient = createAdminClient()

  // Get current user
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { driverPerformance: [] }
  }

  // Get vendor application
  const { data: vendorApp } = await supabase
    .from('vendor_applications')
    .select('id')
    .eq('user_id', user.id)
    .single()

  if (!vendorApp) {
    return { driverPerformance: [] }
  }

  // Get driver performance data
  const { data: drivers } = await supabase
    .from('vendor_drivers')
    .select('id, first_name, last_name')
    .eq('vendor_id', vendorApp.id)
    .eq('is_active', true)

  const driverPerformance: DriverPerformanceData[] = []

  if (drivers) {
    for (const driver of drivers) {
      // Get all assignments for this driver
      const { data: allAssignments } = await adminClient
        .from('booking_assignments')
        .select('id, status, booking_id')
        .eq('vendor_id', vendorApp.id)
        .eq('driver_id', driver.id)

      const completedAssignments = allAssignments?.filter(a => a.status === 'completed') || []
      // Finished trips only: upcoming accepted trips are not failures (vendor audit #8).
      const completionRate = driverCompletionRate((allAssignments ?? []).map(a => a.status))

      // Get ratings for completed bookings
      const bookingIds = ids(completedAssignments.map(a => a.booking_id))

      let averageRating = 0
      let hasRatings = false

      if (bookingIds.length > 0) {
        const { data: reviews } = await adminClient
          .from('reviews')
          .select('rating')
          .in('booking_id', bookingIds)

        if (reviews && reviews.length > 0) {
          const totalRating = reviews.reduce((sum, r) => sum + r.rating, 0)
          averageRating = totalRating / reviews.length
          hasRatings = true
        }
      }

      // Only include drivers with at least 1 completed booking
      if (completedAssignments.length > 0) {
        driverPerformance.push({
          driverId: driver.id,
          driverName: `${driver.first_name} ${driver.last_name}`,
          completedBookings: completedAssignments.length,
          completionRate,
          averageRating: Math.round(averageRating * 10) / 10,
          hasRatings
        })
      }
    }

    // Sort by completed bookings (descending) and limit to top 5
    driverPerformance.sort((a, b) => b.completedBookings - a.completedBookings)
    driverPerformance.splice(5)
  }

  return { driverPerformance }
}
