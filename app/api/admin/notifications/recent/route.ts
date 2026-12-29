/**
 * The signed-in admin's latest notifications and unread count, for the header bell and the
 * sidebar badge.
 *
 * GET /api/admin/notifications/recent?limit=10
 *
 * A route rather than calling the two server actions from the browser: Next runs those one at
 * a time, and navigation and router.refresh() wait behind them, so every admin page was held
 * up for seconds after it opened. The same functions run here and their replies are passed on
 * as they are. Both read only the signed-in user's own rows, so no role check is needed.
 */

import { NextResponse, type NextRequest } from 'next/server'
import {
  getRecentNotificationsAction,
  getUnreadCountAction,
} from '@/app/admin/(shell)/notifications/actions'

const MAX_LIMIT = 50

export async function GET(request: NextRequest): Promise<NextResponse> {
  const limit = Number(request.nextUrl.searchParams.get('limit'))
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    return NextResponse.json({ error: 'Invalid limit' }, { status: 400 })
  }

  try {
    const [recent, unread] = await Promise.all([
      getRecentNotificationsAction(limit),
      getUnreadCountAction(),
    ])
    // Without a session the count comes back as 0, which would wrongly clear the badge.
    if ('error' in recent && recent.error === 'Not authenticated') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    return NextResponse.json({ recent, unread }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error: unknown) {
    console.error('[Admin notifications] route failed:', error)
    return NextResponse.json({ error: 'Failed to fetch notifications' }, { status: 500 })
  }
}
