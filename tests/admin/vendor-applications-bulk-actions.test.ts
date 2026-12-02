/**
 * Vendor applications are decided one at a time, on the review page.
 *
 * The list's bulk "Approve All" / "Reject All" wrote the status column
 * directly. That skipped approve_vendor_application / reject_vendor_application,
 * so a bulk-approved applicant was told "approved" but never got the vendor
 * role (every /vendor page sent them to /unauthorized, and the review page no
 * longer offered a decision to repair it), a bulk reject stored no reason, no
 * email went out, and an already-approved vendor could be flipped to
 * "rejected" while keeping vendor access. Verified in the browser on
 * 2026-12-02.
 *
 * Approving a vendor is a trust decision (licence, documents, bank details),
 * so the bulk decision was removed rather than rebuilt. What is pinned:
 * 1. The bulk bar offers Delete All and nothing that decides an application.
 * 2. The actions module no longer exports the raw status writer, so nothing
 *    can call it again.
 * Radix dropdown and alert dialog are swapped for inline elements because the
 * real ones portal their content and render nothing on the server.
 */
import React, { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// The component is compiled with the classic JSX runtime under Jest.
Object.assign(globalThis, { React })

jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }))
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))

jest.mock('@/components/ui/dropdown-menu', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime')
  const pass = ({ children }: { children?: ReactNode }) => j('div', { children })
  return {
    DropdownMenu: pass,
    DropdownMenuTrigger: pass,
    DropdownMenuContent: pass,
    DropdownMenuLabel: pass,
    DropdownMenuSeparator: () => null,
    DropdownMenuItem: ({ children }: { children?: ReactNode }) => j('div', { role: 'menuitem', children }),
  }
})

jest.mock('@/components/ui/alert-dialog', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime')
  const pass = ({ children }: { children?: ReactNode }) => j('div', { children })
  return {
    AlertDialog: () => null,
    AlertDialogAction: pass,
    AlertDialogCancel: pass,
    AlertDialogContent: pass,
    AlertDialogDescription: pass,
    AlertDialogFooter: pass,
    AlertDialogHeader: pass,
    AlertDialogTitle: pass,
  }
})

jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: jest.fn() }))
jest.mock('@/lib/auth/actions', () => ({ requireAdmin: jest.fn() }))
jest.mock('@/lib/vehicles/server-storage', () => ({ removeVehicleImages: jest.fn() }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

import { BulkActionsBar } from '@/app/admin/(shell)/vendor-applications/components/bulk-actions-bar'
import * as actions from '@/app/admin/(shell)/vendor-applications/actions'

function menuItems(): string[] {
  const html = renderToStaticMarkup(
    createElement(BulkActionsBar, { selectedCount: 2, selectedIds: ['a', 'b'], onClearSelection: () => {} }),
  )
  return Array.from(html.matchAll(/<div role="menuitem">(.*?)<\/div>/g)).map((m) =>
    m[1].replace(/<[^>]+>/g, '').trim(),
  )
}

describe('vendor applications bulk actions', () => {
  it('offers Delete All only, never a bulk approve or reject', () => {
    expect(menuItems()).toEqual(['Delete All'])
  })

  it('no longer exports the raw status writer', () => {
    expect('bulkUpdateVendorApplicationStatus' in actions).toBe(false)
  })

  it('keeps the bulk delete action', () => {
    expect(typeof actions.bulkDeleteVendorApplications).toBe('function')
  })
})
