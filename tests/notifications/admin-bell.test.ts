/**
 * The admin notification bell and sidebar badge.
 *
 * One fake server sits behind both ways the hook can load (server actions, or the API route
 * calling those same actions), so the behaviour tests pass on either. They were recorded
 * against the server action version before the hook moved to the route.
 */
import React from 'react'
import { act } from 'react'
import type { Root } from 'react-dom/client'

// jsdom pulls in an ES module that Jest's own loader refuses, so Node loads it instead.
const { JSDOM } = process
  .getBuiltinModule('module')
  .createRequire(`${process.cwd()}/package.json`)('jsdom') as {
  JSDOM: new (html: string, options: { url: string }) => { window: Window & typeof globalThis }
}

interface Row { id: string; is_read: boolean; category: string; title: string; message: string; link: string | null }
type Bell = ReturnType<typeof import('@/lib/hooks/use-admin-notifications').useAdminNotifications>

const row = (n: number, is_read = false): Row => ({
  id: `n${n}`, is_read, category: 'booking', title: `Title ${n}`, message: `Message ${n}`, link: null,
})

let rows: Row[] = []
let listFails = false
let networkFails = false
let signedIn = true
/** When set, a load reads its rows, then waits here before the reply lands. */
let holds: Array<Promise<void>> = []
let actionLoads = 0
const recentLimits: number[] = []

const mockRecent = async (limit: number) => {
  recentLimits.push(limit)
  if (!signedIn) return { error: 'Not authenticated' }
  if (listFails) return { error: 'Failed to fetch recent notifications' }
  return { data: { notifications: rows.slice(0, limit).map((r) => ({ ...r })), unreadCount: 0, total: rows.length } }
}
const mockUnread = async () => ({ data: signedIn ? rows.filter((r) => !r.is_read).length : 0 })
const mockRead = async (id: string) => {
  rows = rows.map((r) => (r.id === id ? { ...r, is_read: true } : r))
  return { success: true }
}
const mockReadAll = async () => {
  rows = rows.map((r) => ({ ...r, is_read: true }))
  return { success: true }
}
let deleteFails = false
const mockDelete = async (id: string): Promise<{ success?: boolean; error?: string }> => {
  if (deleteFails) return { error: 'no' }
  rows = rows.filter((r) => r.id !== id)
  return { success: true }
}

let throughRoute = false
const direct = <A extends unknown[], R>(fn: (...a: A) => Promise<R>) => async (...a: A): Promise<R> => {
  if (!throughRoute) {
    actionLoads += 1
    if (networkFails) throw new TypeError('Failed to fetch')
  }
  return fn(...a)
}
jest.mock('@/app/admin/(shell)/notifications/actions', () => ({
  getRecentNotificationsAction: (limit: number) => direct(mockRecent)(limit),
  getUnreadCountAction: () => direct(mockUnread)(),
  markNotificationAsReadAction: (id: string) => mockRead(id),
  markAllAsReadAction: () => mockReadAll(),
  deleteNotificationAction: (id: string) => mockDelete(id),
}))

let authListener: (event: string, session: unknown) => void = () => undefined
let insertListener: (payload: { new: Row }) => void = () => undefined
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      onAuthStateChange: (cb: typeof authListener) => {
        authListener = cb
        return { data: { subscription: { unsubscribe: () => undefined } } }
      },
    },
    realtime: { setAuth: async () => undefined },
    removeChannel: async () => undefined,
    channel: () => {
      const channel = {
        on: (_t: string, _f: unknown, cb: typeof insertListener) => { insertListener = cb; return channel },
        subscribe: () => channel,
      }
      return channel
    },
  }),
}))

const mockToasts: Array<{ kind: string; title: string; id?: string }> = []
jest.mock('sonner', () => ({
  toast: {
    info: (title: string, o: { id: string }) => mockToasts.push({ kind: 'info', title, id: o.id }),
    success: (title: string) => mockToasts.push({ kind: 'success', title }),
    error: (title: string) => mockToasts.push({ kind: 'error', title }),
  },
}))

let bell: Bell
const show = (next: Bell): void => { bell = next }
let root: Root
const settle = () => act(async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0)) })
const signIn = () => act(async () => authListener('INITIAL_SESSION', { user: { id: 'u1' } }))
const ids = () => bell.notifications.map((n) => n.id)

async function mount(limit = 3): Promise<void> {
  const { useAdminNotifications } = await import('@/lib/hooks/use-admin-notifications')
  const { createRoot } = await import('react-dom/client')
  const Probe = (): null => { show(useAdminNotifications(limit)); return null }
  root = createRoot(document.createElement('div'))
  await act(async () => root.render(React.createElement(Probe)))
}

const realFetch = global.fetch
beforeEach(() => {
  const { window } = new JSDOM('<!doctype html>', { url: 'http://localhost/admin/dashboard' })
  Object.assign(global, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true })
  rows = [row(5), row(4), row(3, true), row(2), row(1)]
  listFails = false; deleteFails = false; networkFails = false; signedIn = true; throughRoute = false
  holds = []; actionLoads = 0; recentLimits.length = 0; mockToasts.length = 0
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  global.fetch = (async (url: string) => {
    if (networkFails) throw new TypeError('Failed to fetch')
    const { GET } = await import('@/app/api/admin/notifications/recent/route')
    const { NextRequest } = await import('next/server')
    throughRoute = true
    const reply = await GET(new NextRequest(new URL(url, 'http://localhost'))).finally(() => { throughRoute = false })
    await holds.shift()
    return reply
  }) as typeof fetch
})
afterEach(async () => {
  await act(async () => root.unmount())
  const { closeNotificationSyncChannels } = await import('@/lib/notifications/notification-sync')
  closeNotificationSyncChannels()
  global.fetch = realFetch
  jest.restoreAllMocks()
})

describe('behaviour that must not change', () => {
  it('shows the newest rows up to its limit, with the full unread count', async () => {
    await mount(3)
    expect(bell.loading).toBe(true)
    await signIn(); await settle()
    expect(ids()).toEqual(['n5', 'n4', 'n3'])
    expect(bell.unreadCount).toBe(4)
    expect(bell.loading).toBe(false)
    expect(recentLimits).toEqual([3])
  })

  it('still updates the count when only the list fails', async () => {
    listFails = true
    await mount(); await signIn(); await settle()
    expect(ids()).toEqual([])
    expect(bell.unreadCount).toBe(4)
    expect(bell.loading).toBe(false)
  })

  it('keeps what it shows when the network fails, and recovers', async () => {
    await mount(); await signIn(); await settle()
    networkFails = true
    await act(async () => bell.refetch())
    expect(ids()).toEqual(['n5', 'n4', 'n3'])
    expect(bell.unreadCount).toBe(4)
    networkFails = false; rows = [row(6), ...rows]
    await act(async () => bell.refetch())
    expect(ids()).toEqual(['n6', 'n5', 'n4'])
  })

  it('stops loading when the first load fails', async () => {
    networkFails = true
    await mount(); await signIn(); await settle()
    expect(bell.loading).toBe(false)
    expect(ids()).toEqual([])
  })

  it('empties on sign out', async () => {
    await mount(); await signIn(); await settle()
    await act(async () => authListener('SIGNED_OUT', null)); await settle()
    expect(ids()).toEqual([])
    expect(bell.unreadCount).toBe(0)
  })

  it('marks one as read', async () => {
    await mount(); await signIn(); await settle()
    await act(async () => bell.markAsRead('n5'))
    expect(bell.notifications[0].is_read).toBe(true)
    expect(bell.unreadCount).toBe(3)
    expect(ids()).toEqual(['n5', 'n4', 'n3'])
  })

  it('marks all as read', async () => {
    await mount(); await signIn(); await settle()
    await act(async () => bell.markAllAsRead())
    expect(bell.notifications.every((n) => n.is_read)).toBe(true)
    expect(bell.unreadCount).toBe(0)
    expect(mockToasts).toEqual([{ kind: 'success', title: 'All notifications marked as read' }])
  })

  it('deletes one and pulls the next into the list', async () => {
    await mount(); await signIn(); await settle()
    await act(async () => bell.deleteNotification('n4')); await settle()
    expect(ids()).toEqual(['n5', 'n3', 'n2'])
    expect(bell.unreadCount).toBe(3)
  })

  it('puts the row back when a delete fails', async () => {
    deleteFails = true
    await mount(); await signIn(); await settle()
    await act(async () => bell.deleteNotification('n4')); await settle()
    expect(ids()).toEqual(['n5', 'n4', 'n3'])
    expect(bell.unreadCount).toBe(4)
    expect(mockToasts).toEqual([{ kind: 'error', title: 'Failed to delete notification' }])
  })

  it('adds a live notification with one toast', async () => {
    await mount(); await signIn(); await settle()
    const fresh = row(6); rows = [fresh, ...rows]
    await act(async () => insertListener({ new: fresh })); await settle()
    expect(ids()).toEqual(['n6', 'n5', 'n4'])
    expect(bell.unreadCount).toBe(5)
    expect(mockToasts).toEqual([{ kind: 'info', title: 'Title 6', id: 'notification-n6' }])
  })

  it('follows a change made on the notifications page', async () => {
    await mount(); await signIn(); await settle()
    const { publishNotificationChange } = await import('@/lib/notifications/notification-sync')
    rows = rows.filter((r) => r.id !== 'n5')
    await act(async () => publishNotificationChange('admin', 'page', { type: 'deleted', id: 'n5' })); await settle()
    expect(ids()).toEqual(['n4', 'n3', 'n2'])
    expect(bell.unreadCount).toBe(3)
  })
})

describe('loading without holding up the page', () => {
  it('sends no server action to load, so navigation and Refresh do not wait for it', async () => {
    await mount(); await signIn(); await settle()
    expect(ids()).toEqual(['n5', 'n4', 'n3'])
    expect(actionLoads).toBe(0)
  })

  const heldReply = (): (() => void) => {
    let release: () => void = () => undefined
    holds.push(new Promise((resolve) => { release = resolve }))
    return () => release()
  }

  it('does not undo a read when an older reply lands after it', async () => {
    await mount(); await signIn(); await settle()
    const release = heldReply()
    let slow: Promise<void> = Promise.resolve()
    await act(async () => { slow = bell.refetch() }); await settle()
    await act(async () => bell.markAsRead('n5'))
    release(); await act(async () => slow); await settle()
    expect(bell.notifications[0].is_read).toBe(true)
    expect(bell.unreadCount).toBe(3)
  })

  it('does not bring back a deleted row when an older reply lands after it', async () => {
    await mount(); await signIn(); await settle()
    const release = heldReply()
    let slow: Promise<void> = Promise.resolve()
    await act(async () => { slow = bell.refetch() }); await settle()
    await act(async () => bell.deleteNotification('n4')); await settle()
    release(); await act(async () => slow); await settle()
    expect(ids()).toEqual(['n5', 'n3', 'n2'])
    expect(bell.unreadCount).toBe(3)
  })

  it('does not lose a live notification when an older reply lands after it', async () => {
    await mount(); await signIn(); await settle()
    const release = heldReply()
    let slow: Promise<void> = Promise.resolve()
    await act(async () => { slow = bell.refetch() }); await settle()
    const fresh = row(6); rows = [fresh, ...rows]
    await act(async () => insertListener({ new: fresh }))
    release(); await act(async () => slow); await settle()
    expect(ids()).toEqual(['n6', 'n5', 'n4'])
    expect(bell.unreadCount).toBe(5)
  })

  it('keeps the newer of two replies that land out of order', async () => {
    await mount(); await signIn(); await settle()
    const release = heldReply()
    let slow: Promise<void> = Promise.resolve()
    await act(async () => { slow = bell.refetch() }); await settle()
    rows = [row(6), ...rows]
    await act(async () => bell.refetch())
    release(); await act(async () => slow); await settle()
    expect(ids()).toEqual(['n6', 'n5', 'n4'])
  })

  it('keeps the count when the server no longer sees a session', async () => {
    await mount(); await signIn(); await settle()
    signedIn = false
    await act(async () => bell.refetch()); await settle()
    expect(bell.unreadCount).toBe(4)
    expect(ids()).toEqual(['n5', 'n4', 'n3'])
  })

  it('does not undo a read when every attempt was overtaken by a change', async () => {
    await mount(); await signIn(); await settle()
    const releases = [heldReply(), heldReply(), heldReply()]
    let slow: Promise<void> = Promise.resolve()
    await act(async () => { slow = bell.refetch() }); await settle()
    for (const [i, id] of ['n5', 'n4', 'n2'].entries()) {
      await act(async () => bell.markAsRead(id))
      releases[i](); await settle()
    }
    await act(async () => slow); await settle()
    expect(bell.unreadCount).toBe(1)
    expect(bell.notifications.every((n) => n.is_read)).toBe(true)
  })

  it('rejects a limit that is not a sensible number', async () => {
    await mount()
    const { GET } = await import('@/app/api/admin/notifications/recent/route')
    const { NextRequest } = await import('next/server')
    for (const limit of ['0', '-1', '51', 'abc', '2.5', '']) {
      const reply = await GET(new NextRequest(`http://localhost/api/admin/notifications/recent?limit=${limit}`))
      expect(reply.status).toBe(400)
    }
    expect(recentLimits).toEqual([])
  })
})
