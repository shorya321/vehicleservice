/**
 * Revenue chart data for a source or custom range the dashboard page did not preload.
 *
 * GET /api/admin/dashboard/revenue?preset=&from=&to=&source=
 *
 * A route rather than a server action: the proxy answers an expired session's action POST
 * with a redirect, which leaves the caller waiting forever. The proxy does not gate
 * /api/admin, so role and status are both checked here before the service-role query runs.
 */

import { NextResponse, type NextRequest } from 'next/server'
import { getRevenueView } from '@/app/admin/(shell)/dashboard/revenue-view'
import { parseRevenueParams } from '@/lib/dashboard/revenue-params'
import { loadBookingTimezone } from '@/lib/site-settings/timezone'
import { createClient } from '@/lib/supabase/server'

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { data: profile } = await supabase
      .from('profiles')
      .select('role, status')
      .eq('id', user.id)
      .single()
    if (profile?.role !== 'admin' || profile.status !== 'active') {
      return NextResponse.json({ error: 'Forbidden: Admin access required' }, { status: 403 })
    }

    // Pages get this from the root layout, which a route does not run.
    await loadBookingTimezone()

    const data = await getRevenueView(parseRevenueParams(request.nextUrl.search))
    // A failed query comes back as zeros with an error. The chart keeps what it fetches, so
    // it must see a failure rather than store the zeros.
    if ([data.current, ...data.presets].some(({ meta }) => meta.error)) {
      return NextResponse.json({ error: 'Could not load revenue data' }, { status: 500 })
    }
    return NextResponse.json({ data }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error: unknown) {
    console.error('[Revenue Trend] route failed:', error)
    return NextResponse.json({ error: 'Could not load revenue data' }, { status: 500 })
  }
}
