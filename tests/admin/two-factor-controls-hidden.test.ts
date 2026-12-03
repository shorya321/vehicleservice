/**
 * Admin "2FA" controls were never real: the Profile "Enable 2FA" button had no
 * handler, and the Users row/bulk items and filter only flipped
 * profiles.two_factor_enabled, which no login ever checks (auth.mfa_factors is
 * empty). A "2FA" badge would tell an admin an account is protected when it
 * is not. They are hidden until real MFA is built; the column stays.
 *
 * Every component is rendered with the flag ON (the worst case), with the Radix
 * menu, popover, tabs and select swapped for plain elements so their closed
 * contents render too. Neighbouring controls are checked so nothing else goes.
 */
import { jsx } from 'react/jsx-runtime'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as React from 'react'
import type { User } from '@/lib/types/user'

type Props = { children?: ReactNode; asChild?: boolean }

jest.mock('@/components/ui/dropdown-menu', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime')
  const pass = ({ children }: Props) => j('div', { children })
  return {
    DropdownMenu: pass, DropdownMenuTrigger: pass, DropdownMenuContent: pass, DropdownMenuItem: pass,
    DropdownMenuLabel: pass, DropdownMenuSeparator: () => j('hr', {}), DropdownMenuGroup: pass,
  }
})
jest.mock('@/components/ui/popover', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime')
  const pass = ({ children }: Props) => j('div', { children })
  return { Popover: pass, PopoverTrigger: pass, PopoverContent: pass }
})
jest.mock('@/components/ui/select', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime')
  const pass = ({ children }: Props) => j('div', { children })
  return {
    Select: pass, SelectTrigger: pass, SelectContent: pass, SelectItem: pass,
    SelectValue: () => null, SelectGroup: pass, SelectLabel: pass,
  }
})
jest.mock('@/components/ui/tabs', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime')
  const pass = ({ children }: Props) => j('div', { children })
  return { Tabs: pass, TabsList: pass, TabsTrigger: pass, TabsContent: pass }
})
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  usePathname: () => '/admin/users',
  useSearchParams: () => new URLSearchParams(),
}))
jest.mock('sonner', () => ({ toast: { success: () => {}, error: () => {}, warning: () => {} } }))
jest.mock('@/app/admin/(shell)/users/actions', () => new Proxy({}, { get: () => async () => ({}) }))
jest.mock('@/app/admin/(shell)/profile/actions', () => ({
  updateProfile: async () => ({}),
  uploadAvatar: async () => ({}),
  updatePassword: async () => ({}),
  getNotificationPreferences: async () => ({ data: null }),
  updateNotificationPreferences: async () => ({}),
}))

import { UserTableWithBulk } from '@/app/admin/(shell)/users/components/user-table-with-bulk'
import { BulkActionsBar } from '@/app/admin/(shell)/users/components/bulk-actions-bar'
import { UserFiltersComponent } from '@/app/admin/(shell)/users/components/user-filters'
import { ProfileForm } from '@/app/admin/(shell)/profile/profile-form'

// jest.config compiles JSX with the classic runtime; these components rely on
// the automatic one, so give the render a React global instead of editing them.
Object.assign(globalThis, { React })

const TWO_FACTOR = /2fa|two-factor|two factor/i

const USER = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'someone@test.dev',
  full_name: 'Some One',
  phone: '+971500000000',
  role: 'customer',
  status: 'active',
  avatar_url: null,
  email_verified: true,
  two_factor_enabled: true,
  last_sign_in_at: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
} as unknown as User

const render = (component: Parameters<typeof jsx>[0], props: Record<string, unknown>): string =>
  renderToStaticMarkup(jsx(component, props))

describe('admin 2FA controls are hidden', () => {
  it('users table: no 2FA badge or Enable/Disable 2FA item', () => {
    const html = render(UserTableWithBulk, { users: [USER], currentUserId: 'admin-1' })
    expect(html).not.toMatch(TWO_FACTOR)
    expect(html).toContain('Verified')
    expect(html).toContain('Send Password Reset')
    expect(html).toContain('Suspend')
  })

  it('bulk actions: no Disable 2FA item', () => {
    const html = render(BulkActionsBar, { selectedCount: 2, selectedUserIds: [USER.id], onClearSelection: () => {} })
    expect(html).not.toMatch(TWO_FACTOR)
    expect(html).toContain('Send Password Reset')
    expect(html).toContain('Send Verification Email')
    expect(html).toContain('Export to CSV')
  })

  it('filters: no 2FA Enabled filter', () => {
    const html = render(UserFiltersComponent, { filters: { page: 1, limit: 10 }, onFiltersChange: () => {} })
    expect(html).not.toMatch(TWO_FACTOR)
    expect(html).toContain('Email Verified')
    expect(html).toContain('Has Signed In')
  })

  it('profile: no Two-Factor Authentication card', () => {
    const html = render(ProfileForm, { user: USER })
    expect(html).not.toMatch(TWO_FACTOR)
    expect(html).toContain('Change Password')
    expect(html).toContain('Personal Information')
  })
})
