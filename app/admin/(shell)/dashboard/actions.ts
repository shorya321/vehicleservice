'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
// subDays still used for a rolling 48-hour window, which is a duration rather
// than a day boundary and so needs no timezone.
import { format, subDays } from 'date-fns'
import { getBookingTimezone, bookingToday, startOfBookingDayUtc, bookingDaysAgoUtc } from '@/lib/utils/timezone'
import {
  bucketKeyForDubaiDay,
  buildBuckets,
  dubaiDayFromIso,
  presetForPeriod,
  resolveRevenueRange,
  resolveRevenueSource,
  toUtcBounds,
  type PeriodType,
  type RevenueRangeInput,
  type RevenueSource,
  type RevenueTrendPoint,
  type RevenueTrendResult,
} from '@/lib/dashboard/revenue-range'
import { routeLabel } from '@/lib/trips/display'
import { customerPickupName } from '@/lib/dashboard/upcoming-pickups'

export interface DashboardMetrics {
  // Primary KPIs
  todayRevenue: number
  revenueChange: number
  activeBookings: number
  pendingActions: number
  completedBookingsToday: number
  rejectedBookings: number

  // Recent bookings
  recentBookings: Array<{
    id: string
    bookingNumber: string
    tripNumber: string
    customerName: string
    route: string
    status: string
    amount: number
    time: string
  }>

  // Quick stats
  availableUsers: number
  activeVendors: number
  availableVehicles: number
  topRoute: string

  // Alerts
  alerts: Array<{
    type: 'warning' | 'error' | 'info'
    message: string
    count?: number
  }>

  // Recent activities
  recentActivities: Array<{
    id: string
    type: 'booking_created' | 'vendor_application' | 'booking_confirmed' | 'payment_completed' | 'vehicle_added' | 'user_registered' | 'booking_rejected'
    description: string
    timestamp: string
    timeAgo: string
    userInfo?: string
  }>
}

const KPI_TABLES = ['bookings', 'business_bookings'] as const
const TEST_BOOKING_PATTERN = 'TEST-%'

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  const adminClient = createAdminClient()
  // Dubai days, not the server's. getRevenueTrend() further down this same file
  // already buckets by Dubai day, so a UTC "today" here made the two panels on
  // one dashboard disagree for the first four hours of every day.
  const today = startOfBookingDayUtc()
  const yesterday = bookingDaysAgoUtc(1)

  // The KPI cards count customer and business bookings together, the same
  // tables the revenue chart sums, and skip the TEST- rows the bookings page
  // also leaves out.
  const sumPaidRevenue = async (fromIso: string, toIso?: string): Promise<number> => {
    const totals = await Promise.all(
      KPI_TABLES.map(async (table) => {
        let query = adminClient
          .from(table)
          .select('total_price')
          .eq('payment_status', 'completed')
          .not('booking_number', 'like', TEST_BOOKING_PATTERN)
          .gte('created_at', fromIso)
        if (toIso) query = query.lt('created_at', toIso)
        const { data } = await query
        return (data ?? []).reduce((sum, b) => sum + Number(b.total_price), 0)
      })
    )
    return totals.reduce((sum, total) => sum + total, 0)
  }

  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const twoDaysAgo = subDays(new Date(), 2)

  // Every query at once. None needs another's answer, and waiting for them one by one made
  // the dashboard take seconds to open. A failed query answers with null data, not a throw,
  // so it empties its own card and leaves the rest alone.
  const [
    [todayRevenue, yesterdayRevenue],
    activeCounts,
    { data: pendingAssignments },
    { data: pendingPaymentRows },
    { data: rejectedAssignments },
    completedCounts,
    [{ data: recentBookingsData }, { data: recentBusinessBookingsData }],
    { data: availableUsers },
    { data: vendors },
    { data: vehicles },
    routeResults,
    { data: lowDrivers },
    { data: recentBookingsActivity },
    { data: recentBusinessActivity },
    { data: recentVendorApps },
    { data: recentVehicles },
    { data: recentUsers },
  ] = await Promise.all([
    Promise.all([
      sumPaidRevenue(today.toISOString()),
      sumPaidRevenue(yesterday.toISOString(), today.toISOString()),
    ]),
    // Active bookings: confirmed, pickup within the next 24 hours
    Promise.all(
      KPI_TABLES.map(async (table) => {
        const { count } = await adminClient
          .from(table)
          .select('id', { count: 'exact', head: true })
          .eq('booking_status', 'confirmed')
          .not('booking_number', 'like', TEST_BOOKING_PATTERN)
          .gte('pickup_datetime', new Date().toISOString())
          .lte('pickup_datetime', tomorrow.toISOString())
        return count ?? 0
      })
    ),
    // Pending actions: unassigned bookings, pending payments, rejected bookings
    adminClient
      .from('booking_assignments')
      .select('id')
      .eq('status', 'pending'),
    adminClient
      .from('bookings')
      .select('id, booking_group_id')
      .in('payment_status', ['pending', 'failed'])
      .gte('created_at', yesterday.toISOString()),
    adminClient
      .from('booking_assignments')
      .select('id')
      .eq('status', 'rejected'),
    // Completed today: booking and payment both completed
    Promise.all(
      KPI_TABLES.map(async (table) => {
        const { count } = await adminClient
          .from(table)
          .select('id', { count: 'exact', head: true })
          .gte('created_at', today.toISOString())
          .eq('booking_status', 'completed')
          .eq('payment_status', 'completed')
          .not('booking_number', 'like', TEST_BOOKING_PATTERN)
        return count ?? 0
      })
    ),
    // Recent bookings, customer and business
    Promise.all([
      adminClient
        .from('bookings')
        .select(`
          id,
          booking_number,
          trip_number,
          booking_status,
          total_price,
          pickup_datetime,
          created_at,
          trip_type,
          duration_hours,
          guest_email,
          customer:profiles!customer_id(full_name),
          booking_passengers(first_name, last_name, is_primary),
          from_location:locations!from_location_id(name),
          to_location:locations!to_location_id(name)
        `)
        .order('created_at', { ascending: false })
        .limit(5),
      adminClient
        .from('business_bookings')
        .select(`
          id,
          booking_number,
          trip_number,
          booking_status,
          total_price,
          pickup_datetime,
          created_at,
          customer_name,
          trip_type,
          duration_hours,
          from_location:locations!from_location_id(name),
          to_location:locations!to_location_id(name)
        `)
        .order('created_at', { ascending: false })
        .limit(5)
    ]),
    // Quick stats
    adminClient
      .from('profiles')
      .select('id')
      .eq('status', 'active'),
    adminClient
      .from('vendor_applications')
      .select('id')
      .eq('status', 'approved'),
    adminClient
      .from('vehicles')
      .select('id')
      .eq('is_available', true),
    // Top route today
    Promise.all(
      KPI_TABLES.map((table) =>
        adminClient
          .from(table)
          .select(`
            from_location:locations!from_location_id(name),
            to_location:locations!to_location_id(name)
          `)
          .gte('created_at', today.toISOString())
          .not('booking_number', 'like', TEST_BOOKING_PATTERN)
          // Hourly hire has no destination, so it is not a route.
          .neq('trip_type', 'hourly')
      )
    ),
    adminClient
      .from('vendor_drivers')
      .select('id')
      .eq('is_available', true),
    // Activity feed, last 48 hours
    adminClient
      .from('bookings')
      .select(`
        id,
        booking_number,
        trip_number,
        created_at,
        trip_type,
        duration_hours,
        guest_email,
        customer:profiles!customer_id(full_name),
        booking_passengers(first_name, last_name, is_primary),
        from_location:locations!from_location_id(name),
        to_location:locations!to_location_id(name)
      `)
      .gte('created_at', twoDaysAgo.toISOString())
      .order('created_at', { ascending: false })
      .limit(10),
    adminClient
      .from('business_bookings')
      .select(`
        id,
        booking_number,
        trip_number,
        created_at,
        customer_name,
        trip_type,
        duration_hours,
        from_location:locations!from_location_id(name),
        to_location:locations!to_location_id(name)
      `)
      .gte('created_at', twoDaysAgo.toISOString())
      .order('created_at', { ascending: false })
      .limit(10),
    adminClient
      .from('vendor_applications')
      .select(`
        id,
        business_name,
        created_at,
        user:profiles!user_id(full_name)
      `)
      .gte('created_at', twoDaysAgo.toISOString())
      .order('created_at', { ascending: false })
      .limit(5),
    adminClient
      .from('vehicles')
      .select(`
        id,
        make,
        model,
        created_at,
        vendor:vendor_applications!business_id(business_name)
      `)
      .gte('created_at', twoDaysAgo.toISOString())
      .order('created_at', { ascending: false })
      .limit(5),
    adminClient
      .from('profiles')
      .select('id, full_name, created_at')
      .gte('created_at', twoDaysAgo.toISOString())
      .order('created_at', { ascending: false })
      .limit(5),
  ])

  const revenueChange = yesterdayRevenue > 0
    ? ((todayRevenue - yesterdayRevenue) / yesterdayRevenue) * 100
    : 0

  const activeBookings = activeCounts.reduce((sum, count) => sum + count, 0)

  // Get pending actions (unassigned bookings + pending payments + rejected bookings)
  // A round trip or multi-city trip is one payment, so it counts once, not once per journey.
  const pendingPayments = pendingPaymentRows
    ? Array.from(
        new Map(pendingPaymentRows.map((row) => [row.booking_group_id ?? row.id, row])).values()
      )
    : null

  const pendingActions = (pendingAssignments?.length || 0) + (pendingPayments?.length || 0) + (rejectedAssignments?.length || 0)
  const rejectedBookings = rejectedAssignments?.length || 0

  // Get completed bookings today (booking completed and payment completed)
  const completedBookingsToday = completedCounts.reduce((sum, count) => sum + count, 0)

  // Get recent bookings (regular + business)
  const regularMapped = recentBookingsData?.map(b => ({
    id: b.id,
    bookingNumber: b.booking_number,
    tripNumber: b.trip_number,
    customerName: customerPickupName(b.customer?.full_name, b.booking_passengers, b.guest_email),
    route: routeLabel(b, b.from_location?.name, b.to_location?.name),
    status: b.booking_status,
    amount: Number(b.total_price),
    time: new Date(b.pickup_datetime).toLocaleString('en-US', {
      timeZone: getBookingTimezone(),
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }),
    _createdAt: b.created_at || ''
  })) || []

  const businessMapped = recentBusinessBookingsData?.map(b => ({
    id: b.id,
    bookingNumber: b.booking_number,
    tripNumber: b.trip_number,
    customerName: b.customer_name || 'Business Guest',
    route: routeLabel(b, b.from_location?.name, b.to_location?.name),
    status: b.booking_status,
    amount: Number(b.total_price),
    time: new Date(b.pickup_datetime).toLocaleString('en-US', {
      timeZone: getBookingTimezone(),
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }),
    _createdAt: b.created_at || ''
  })) || []

  const recentBookings: DashboardMetrics['recentBookings'] = [...regularMapped, ...businessMapped]
    .sort((a, b) => new Date(b._createdAt).getTime() - new Date(a._createdAt).getTime())
    .slice(0, 5)
    .map(({ _createdAt, ...rest }) => rest)

  // Get top route today
  const todayRoutes = routeResults.flatMap(({ data }) => data ?? [])

  const routeCounts = new Map<string, number>()
  todayRoutes.forEach(r => {
    if (r.from_location && r.to_location) {
      const route = `${r.from_location.name} → ${r.to_location.name}`
      routeCounts.set(route, (routeCounts.get(route) || 0) + 1)
    }
  })

  const topRoute = Array.from(routeCounts.entries())
    .sort((a, b) => b[1] - a[1])[0]?.[0] || 'No bookings today'

  // Build alerts
  const alerts: DashboardMetrics['alerts'] = []

  if (pendingAssignments && pendingAssignments.length > 0) {
    alerts.push({
      type: 'warning',
      message: 'Bookings awaiting vendor assignment',
      count: pendingAssignments.length
    })
  }

  if (rejectedAssignments && rejectedAssignments.length > 0) {
    alerts.push({
      type: 'warning',
      message: 'Rejected bookings need reassignment',
      count: rejectedAssignments.length
    })
  }

  if (pendingPayments && pendingPayments.length > 0) {
    alerts.push({
      type: 'error',
      message: 'Failed or pending payments',
      count: pendingPayments.length
    })
  }

  if (lowDrivers && lowDrivers.length < 5) {
    alerts.push({
      type: 'info',
      message: `Only ${lowDrivers.length} drivers available`,
    })
  }

  // Get recent activities (last 48 hours)
  const activities: DashboardMetrics['recentActivities'] = []

  // Recent bookings
  recentBookingsActivity?.forEach(booking => {
    const customerName = customerPickupName(booking.customer?.full_name, booking.booking_passengers, booking.guest_email)
    const route = routeLabel(booking, booking.from_location?.name, booking.to_location?.name)
    activities.push({
      id: `booking-${booking.id}`,
      type: 'booking_created',
      description: `New booking ${booking.trip_number || booking.booking_number} created`,
      timestamp: booking.created_at ?? '',
      timeAgo: booking.created_at ? formatTimeAgo(booking.created_at) : '',
      userInfo: `${customerName} • ${route}`
    })
  })

  // Recent business bookings
  recentBusinessActivity?.forEach(booking => {
    const route = routeLabel(booking, booking.from_location?.name, booking.to_location?.name)
    activities.push({
      id: `business-booking-${booking.id}`,
      type: 'booking_created',
      description: `New business booking ${booking.trip_number || booking.booking_number} created`,
      timestamp: booking.created_at || '',
      timeAgo: formatTimeAgo(booking.created_at || ''),
      userInfo: `${booking.customer_name} • ${route}`
    })
  })

  // Recent vendor applications
  recentVendorApps?.forEach(app => {
    const userName = app.user?.full_name || 'Unknown User'
    activities.push({
      id: `vendor-${app.id}`,
      type: 'vendor_application',
      description: `New vendor application submitted`,
      timestamp: app.created_at,
      timeAgo: formatTimeAgo(app.created_at),
      userInfo: `${userName} • ${app.business_name}`
    })
  })

  // Recent vehicle additions
  recentVehicles?.forEach(vehicle => {
    const vendorName = vehicle.vendor?.business_name || 'Unknown Vendor'
    activities.push({
      id: `vehicle-${vehicle.id}`,
      type: 'vehicle_added',
      description: `New vehicle added to fleet`,
      timestamp: vehicle.created_at,
      timeAgo: formatTimeAgo(vehicle.created_at),
      userInfo: `${vendorName} • ${vehicle.make} ${vehicle.model}`
    })
  })

  // Recent user registrations
  recentUsers?.forEach(user => {
    activities.push({
      id: `user-${user.id}`,
      type: 'user_registered',
      description: `New user registered`,
      timestamp: user.created_at,
      timeAgo: formatTimeAgo(user.created_at),
      userInfo: user.full_name || 'Unknown User'
    })
  })

  // Sort all activities by timestamp (newest first) and limit to 10
  const recentActivities = activities
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 10)

  return {
    todayRevenue,
    revenueChange,
    activeBookings,
    pendingActions,
    completedBookingsToday,
    rejectedBookings,
    recentBookings,
    availableUsers: availableUsers?.length || 0,
    activeVendors: vendors?.length || 0,
    availableVehicles: vehicles?.length || 0,
    topRoute,
    alerts,
    recentActivities
  }
}

/** PostgREST returns at most 1000 rows per request. */
const REVENUE_PAGE_SIZE = 1000

/** Safety stop so a pathological range can't page forever. */
const REVENUE_MAX_ROWS = 50_000

/**
 * Production counts only settled revenue. Development also counts in-flight
 * payments so a fresh local DB isn't blank. The difference is surfaced in
 * the returned meta rather than left silent.
 */
function includedPaymentStatuses(): string[] {
  return process.env.NODE_ENV === 'development'
    ? ['completed', 'pending', 'processing']
    : ['completed']
}

function normalizeTrendInput(input: RevenueRangeInput | PeriodType): RevenueRangeInput {
  if (typeof input === 'string') return { preset: presetForPeriod(input) }
  return input
}

/**
 * Both sides of the business. The chart reports platform revenue, so a booking
 * sold through a business tenant counts the same as one sold direct; leaving
 * `business_bookings` out under-reported the total with no cue on the card.
 */
const REVENUE_TABLES = ['bookings', 'business_bookings'] as const

type RevenueTable = (typeof REVENUE_TABLES)[number]

/**
 * A fixed map, not a string built from the query param: `?source=` is
 * user-editable and must never be able to name a table.
 */
const TABLES_BY_SOURCE: Record<RevenueSource, ReadonlyArray<RevenueTable>> = {
  all: REVENUE_TABLES,
  customer: ['bookings'],
  business: ['business_bookings'],
}

type RevenueRow = { total_price: number | null; created_at: string }

/**
 * The admin chart's own input. Kept local rather than folded into
 * `RevenueRangeInput`, which the vendor dashboard also consumes.
 */
type RevenueTrendInput = RevenueRangeInput & { source?: string }

/**
 * Pages through every booking in the window, for one table.
 *
 * The previous implementation issued a single unbounded query, which PostgREST
 * silently capped at 1000 rows, and because it ordered ascending, the rows it
 * dropped were the most recent ones.
 */
async function fetchBookingsInRange(
  adminClient: ReturnType<typeof createAdminClient>,
  table: RevenueTable,
  fromUtc: Date,
  toUtcExclusive: Date,
  statuses: string[]
): Promise<{ rows: RevenueRow[]; truncated: boolean }> {
  const rows: RevenueRow[] = []

  for (let page = 0; page * REVENUE_PAGE_SIZE < REVENUE_MAX_ROWS; page++) {
    const start = page * REVENUE_PAGE_SIZE
    const { data, error } = await adminClient
      .from(table)
      .select('total_price, created_at')
      .in('payment_status', statuses)
      .gte('created_at', fromUtc.toISOString())
      .lt('created_at', toUtcExclusive.toISOString())
      .order('created_at', { ascending: true })
      .range(start, start + REVENUE_PAGE_SIZE - 1)

    if (error) throw new Error(error.message)
    if (!data || data.length === 0) return { rows, truncated: false }

    rows.push(...(data as RevenueRow[]))

    if (data.length < REVENUE_PAGE_SIZE) return { rows, truncated: false }
  }

  return { rows, truncated: true }
}

/** Whether a table holds any revenue at all, to tell "empty range" from "no history". */
async function countAllRevenueRows(
  adminClient: ReturnType<typeof createAdminClient>,
  table: RevenueTable,
  statuses: string[]
): Promise<number> {
  const { count } = await adminClient
    .from(table)
    .select('id', { count: 'exact', head: true })
    .in('payment_status', statuses)

  return count ?? 0
}

export async function getRevenueTrendWithMeta(
  input: RevenueTrendInput | PeriodType = {}
): Promise<RevenueTrendResult> {
  const adminClient = createAdminClient()
  const range = resolveRevenueRange(normalizeTrendInput(input), bookingToday())
  const buckets = buildBuckets(range)
  const statuses = includedPaymentStatuses()
  const source = resolveRevenueSource(typeof input === 'string' ? undefined : input.source)
  const tables = TABLES_BY_SOURCE[source]

  const emptyPoints: RevenueTrendPoint[] = buckets.map(({ date, label }) => ({
    date,
    label,
    revenue: 0,
  }))

  try {
    const { fromUtc, toUtcExclusive } = toUtcBounds(range)

    // Platform and business bookings are two tables but one revenue line, so
    // the selected ones are paged over the same window and merged before
    // bucketing. `hasAnyHistory` counts the same tables, so "no revenue
    // recorded yet" reflects the selected source rather than the whole DB.
    const [fetched, counts] = await Promise.all([
      Promise.all(
        tables.map((table) =>
          fetchBookingsInRange(adminClient, table, fromUtc, toUtcExclusive, statuses)
        )
      ),
      Promise.all(tables.map((table) => countAllRevenueRows(adminClient, table, statuses))),
    ])

    const rows = fetched.flatMap((result) => result.rows)
    const truncated = fetched.some((result) => result.truncated)
    const historyCount = counts.reduce((sum, count) => sum + count, 0)

    const totalsByBucket = new Map<string, number>()
    for (const row of rows) {
      if (!row.created_at) continue
      const key = bucketKeyForDubaiDay(dubaiDayFromIso(row.created_at), range.bucket)
      totalsByBucket.set(key, (totalsByBucket.get(key) ?? 0) + Number(row.total_price || 0))
    }

    return {
      points: buckets.map(({ key, date, label }) => ({
        date,
        label,
        revenue: totalsByBucket.get(key) ?? 0,
      })),
      meta: {
        range,
        source,
        totalRows: rows.length,
        truncated,
        hasAnyHistory: historyCount > 0,
        includedPaymentStatuses: statuses,
        error: null,
      },
    }
  } catch (error: unknown) {
    // Previously a failed query only logged and then rendered as zeros, which
    // is indistinguishable from "no revenue". Surface it instead. The chart prints
    // this after "Could not load revenue data.", so it never carries database
    // text (admin audit #4 batch 2); the detail stays in the server log.
    console.error('[Revenue Trend] Error fetching bookings:', error)
    const message = 'Refresh the page to try again.'

    return {
      points: emptyPoints,
      meta: {
        range,
        source,
        totalRows: 0,
        truncated: false,
        hasAnyHistory: false,
        includedPaymentStatuses: statuses,
        error: message,
      },
    }
  }
}

/**
 * Backwards-compatible wrapper: returns just the points.
 *
 * Accepts the legacy `PeriodType` so existing callers keep working; prefer
 * `getRevenueTrendWithMeta` for new code, which reports sparse/truncated data.
 */
export async function getRevenueTrend(
  input: RevenueRangeInput | PeriodType = {}
): Promise<RevenueTrendPoint[]> {
  const { points } = await getRevenueTrendWithMeta(input)
  return points
}

// Helper function to format time ago
function formatTimeAgo(timestamp: string): string {
  const now = new Date()
  const then = new Date(timestamp)
  const diffInMinutes = Math.floor((now.getTime() - then.getTime()) / (1000 * 60))

  if (diffInMinutes < 1) return 'Just now'
  if (diffInMinutes < 60) return `${diffInMinutes}m ago`

  const diffInHours = Math.floor(diffInMinutes / 60)
  if (diffInHours < 24) return `${diffInHours}h ago`

  const diffInDays = Math.floor(diffInHours / 24)
  if (diffInDays === 1) return 'Yesterday'
  if (diffInDays < 7) return `${diffInDays}d ago`

  return format(then, 'MMM d')
}