/**
 * Three gaps on the admin vendor application review, found walking the full
 * apply -> reject -> resubmit -> approve loop in the browser on 2026-12-02:
 *
 * 1. The list only reached the review page through the row's "..." menu. The
 *    business name now links there too, so the Approve / Reject buttons are one
 *    obvious click away.
 * 2. A resubmitted application showed only its latest decision. The earlier
 *    rejection (reason, notes, when, by whom) lives in review_history, which
 *    only the applicant's page rendered. The admin page now lists it.
 * 3. Approve fired on one click while Reject asked first. Approve now opens a
 *    confirmation saying what approving does (vendor access + email).
 *
 * The click behaviour itself (Approve opens the dialog, Confirm approves) is
 * verified in the browser; there is no DOM test environment here, so these
 * tests pin what renders. Radix dropdown and dialogs are swapped for inline
 * elements because the real ones portal their content and render nothing on
 * the server.
 */
import React, { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// Components are compiled with the classic JSX runtime under Jest.
Object.assign(globalThis, { React })

jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }) }))
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn() } }))

jest.mock('@/components/ui/dropdown-menu', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime')
  const pass = ({ children }: { children?: ReactNode }) => j('div', { children })
  return {
    DropdownMenu: pass,
    DropdownMenuTrigger: pass,
    DropdownMenuContent: pass,
    DropdownMenuLabel: pass,
    DropdownMenuSeparator: () => null,
    DropdownMenuItem: pass,
  }
})

/** Dialog contents always render, open or not, so the markup shows what the dialog would say. */
function inlineDialog(names: string[]) {
  const { jsx: j } = jest.requireActual('react/jsx-runtime')
  const pass = ({ children }: { children?: ReactNode }) => j('div', { children })
  return Object.fromEntries(names.map((n) => [n, pass]))
}
jest.mock('@/components/ui/alert-dialog', () =>
  inlineDialog([
    'AlertDialog', 'AlertDialogAction', 'AlertDialogCancel', 'AlertDialogContent',
    'AlertDialogDescription', 'AlertDialogFooter', 'AlertDialogHeader', 'AlertDialogTitle',
  ]),
)
jest.mock('@/components/ui/dialog', () =>
  inlineDialog(['Dialog', 'DialogContent', 'DialogDescription', 'DialogFooter', 'DialogHeader', 'DialogTitle']),
)

const approveVendorApplication = jest.fn()
jest.mock('@/app/admin/(shell)/vendor-applications/[id]/actions', () => ({
  approveVendorApplication: (...args: unknown[]) => approveVendorApplication(...args),
  rejectVendorApplication: jest.fn(),
}))
jest.mock('@/app/admin/(shell)/vendor-applications/actions', () => ({
  deleteVendorApplication: jest.fn(),
  bulkDeleteVendorApplications: jest.fn(),
}))

import { VendorApplicationsTableClient } from '@/app/admin/(shell)/vendor-applications/components/vendor-applications-table-client'
import { VendorApplicationActions } from '@/app/admin/(shell)/vendor-applications/[id]/components/vendor-application-actions'
import { EarlierDecisions } from '@/app/admin/(shell)/vendor-applications/[id]/components/earlier-decisions'

const APP_ID = '00000000-0000-0000-0000-0000000000a1'

describe('gap 1: list links the business name to the review page', () => {
  it('renders the business name as a link to /admin/vendor-applications/<id>', () => {
    const html = renderToStaticMarkup(
      createElement(VendorApplicationsTableClient, {
        applications: [
          {
            id: APP_ID,
            business_name: 'Falcon Rides',
            registration_number: null,
            business_email: 'ops@falcon.test',
            business_phone: null,
            status: 'pending',
            created_at: '2026-12-01T08:00:00Z',
            reviewed_at: null,
            user: { id: 'u1', email: 'owner@falcon.test', full_name: 'Owner' },
            reviewer: null,
          },
        ],
      }),
    )
    expect(html).toMatch(
      new RegExp(`<a[^>]*href="/admin/vendor-applications/${APP_ID}"[^>]*>Falcon Rides</a>`),
    )
  })
})

describe('gap 2: earlier decisions on a resubmitted application', () => {
  it('lists each superseded decision with reason, notes, reviewer and resubmit time', () => {
    const html = renderToStaticMarkup(
      createElement(EarlierDecisions, {
        entries: [
          {
            status: 'rejected',
            rejection_reason: 'Trade licence number missing',
            admin_notes: 'Called them on Monday',
            reviewed_at: '2026-11-20T10:00:00Z',
            reviewed_by: 'admin-1',
            resubmitted_at: '2026-11-22T09:00:00Z',
          },
        ],
        reviewerNames: { 'admin-1': 'Asha Admin' },
      }),
    )
    expect(html).toContain('Earlier Decisions')
    expect(html).toContain('Trade licence number missing')
    expect(html).toContain('Called them on Monday')
    expect(html).toContain('Asha Admin')
    expect(html).toContain('Resubmitted')
  })

  it('renders nothing when the application was never resubmitted', () => {
    expect(renderToStaticMarkup(createElement(EarlierDecisions, { entries: [], reviewerNames: {} }))).toBe('')
  })
})

describe('gap 3: approve asks for confirmation', () => {
  it('has an approve confirmation that names the business and what approving does', () => {
    const html = renderToStaticMarkup(
      createElement(VendorApplicationActions, {
        applicationId: APP_ID,
        expectedUpdatedAt: '2026-12-01T08:00:00.123456+00:00',
        businessName: 'Falcon Rides',
      }),
    )
    expect(html).toContain('Approve Falcon Rides?')
    expect(html).toContain('vendor dashboard')
    expect(html).toContain('Confirm Approval')
  })

  it('does not approve on render', () => {
    renderToStaticMarkup(
      createElement(VendorApplicationActions, {
        applicationId: APP_ID,
        expectedUpdatedAt: '2026-12-01T08:00:00.123456+00:00',
        businessName: 'Falcon Rides',
      }),
    )
    expect(approveVendorApplication).not.toHaveBeenCalled()
  })
})
