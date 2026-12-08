'use server'

import { AdminActionError, runAdminAction, type AdminActionResult } from '@/lib/admin/actions/action-result'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireAdmin } from '@/lib/auth/actions'
import { removeVehicleImages } from '@/lib/vehicles/server-storage'
import { revalidatePath } from 'next/cache'
import { getSuspendedVendorIds } from '@/lib/vendor/suspension'

export async function getVendorApplicationsStats() {
  try {
    await requireAdmin()
    const supabase = createAdminClient()
    
    let total = 0, pending = 0, approved = 0, rejected = 0, suspended = 0
    
    // Get total count
    try {
      const { count, error } = await supabase
        .from('vendor_applications')
        .select('*', { count: 'exact', head: true })
        
      if (error) {
        console.error('Error fetching total vendor applications:', error)
        throw error
      }
      total = count || 0
    } catch (error) {
      console.error('Failed to fetch total count:', error)
    }

    // Get pending count
    try {
      const { count, error } = await supabase
        .from('vendor_applications')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'pending')
        
      if (error) {
        console.error('Error fetching pending vendor applications:', error)
        throw error
      }
      pending = count || 0
    } catch (error) {
      console.error('Failed to fetch pending count:', error)
    }

    // Get approved count
    try {
      const { count, error } = await supabase
        .from('vendor_applications')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'approved')
        
      if (error) {
        console.error('Error fetching approved vendor applications:', error)
        throw error
      }
      approved = count || 0
    } catch (error) {
      console.error('Failed to fetch approved count:', error)
    }

    // Get rejected count
    try {
      const { count, error } = await supabase
        .from('vendor_applications')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'rejected')
        
      if (error) {
        console.error('Error fetching rejected vendor applications:', error)
        throw error
      }
      rejected = count || 0
    } catch (error) {
      console.error('Failed to fetch rejected count:', error)
    }

    // Approved vendors currently suspended (still counted under approved).
    try {
      const { count, error } = await supabase
        .from('vendor_suspensions')
        .select('*', { count: 'exact', head: true })
        .is('lifted_at', null)
      if (error) throw error
      suspended = count || 0
    } catch (error) {
      console.error('Failed to fetch suspended count:', error)
    }

    return {
      total,
      pending,
      approved,
      rejected,
      suspended
    }
  } catch (error) {
    console.error('Error in getVendorApplicationsStats:', error)
    // Return default values on error
    return {
      total: 0,
      pending: 0,
      approved: 0,
      rejected: 0,
      suspended: 0
    }
  }
}

export async function getVendorApplications({
  search,
  status,
  page = 1,
  limit = 10
}: {
  search?: string
  status?: string
  page?: number
  limit?: number
}) {
  try {
    await requireAdmin()
    const supabase = createAdminClient()
    const offset = (page - 1) * limit

    let query = supabase
      .from('vendor_applications')
      .select(`
        *,
        user:profiles!vendor_applications_user_id_fkey(
          id,
          email,
          full_name
        ),
        reviewer:profiles!vendor_applications_reviewed_by_fkey(
          id,
          email,
          full_name
        )
      `, { count: 'exact' })

    // Add search filter
    if (search) {
      query = query.or(`business_name.ilike.%${search}%,business_email.ilike.%${search}%`)
    }

    // Add status filter
    if (status && status !== 'all') {
      query = query.eq('status', status)
    }

    // Add pagination
    query = query
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1)

    const { data, error, count } = await query

    if (error) {
      console.error('Error fetching vendor applications:', error)
      throw error
    }

    // Flag suspended vendors so the list can badge them.
    const rows = data || []
    const suspendedIds = await getSuspendedVendorIds(
      rows.filter((row) => row.status === 'approved').map((row) => row.id)
    )

    return {
      data: rows.map((row) => ({ ...row, suspended: suspendedIds.has(row.id) })),
      count: count || 0,
      error: null
    }
  } catch (error) {
    console.error('Error in getVendorApplications:', error)
    return {
      data: [],
      count: 0,
      error: 'Failed to fetch vendor applications'
    }
  }
}

export async function deleteVendorApplication(id: string): Promise<AdminActionResult<{ success: true }>> {
  return runAdminAction('deleteVendorApplication', 'Could not delete this application. Please try again.', async () => {
    await requireAdmin()
    const supabase = createAdminClient()

    // Read the image URLs first. `vehicles.business_id` is ON DELETE CASCADE, so
    // deleting the application destroys that vendor's vehicles along with it, and
    // with them the only record of where their images live. Verified: the cascade
    // clears `vendor_direct_bookings` before it reaches `vehicles`, so the
    // RESTRICT on `vendor_direct_bookings.vehicle_id` never blocks this.
    const { data: vehicles } = await supabase
      .from('vehicles')
      .select('primary_image_url, business_id')
      .eq('business_id', id)

    const { error } = await supabase
      .from('vendor_applications')
      .delete()
      .eq('id', id)

    if (error) {
      console.error('[Vendor Applications] Error deleting application:', error)
      throw new AdminActionError('Could not delete this application. Please try again.')
    }

    // Only after the row is gone, so a failed delete never destroys live images.
    // Best-effort by design: this never throws, so a storage hiccup cannot report
    // a delete that actually succeeded as a failure.
    await removeVehicleImages(
      (vehicles ?? []).map((vehicle) => ({ url: vehicle.primary_image_url, businessId: vehicle.business_id }))
    )

    revalidatePath('/admin/vendor-applications')
    return { success: true as const }
  })
}

export async function bulkDeleteVendorApplications(ids: string[]): Promise<AdminActionResult<{ count: number }>> {
  return runAdminAction('bulkDeleteVendorApplications', 'Could not delete these applications. Please try again.', async () => {
    await requireAdmin()

    if (ids.length === 0) {
      return { count: 0 }
    }

    const supabase = createAdminClient()

    // Same cascade as the single delete above, so the same read-then-delete
    // ordering applies.
    const { data: vehicles } = await supabase
      .from('vehicles')
      .select('primary_image_url, business_id')
      .in('business_id', ids)

    const { error } = await supabase
      .from('vendor_applications')
      .delete()
      .in('id', ids)

    if (error) {
      console.error('[Vendor Applications] Error bulk deleting applications:', error)
      throw new AdminActionError('Could not delete these applications. Please try again.')
    }

    await removeVehicleImages(
      (vehicles ?? []).map((vehicle) => ({ url: vehicle.primary_image_url, businessId: vehicle.business_id }))
    )

    revalidatePath('/admin/vendor-applications')
    return { count: ids.length }
  })
}

// No bulk approve or reject here on purpose. A decision must go through
// approveVendorApplication / rejectVendorApplication in ./[id]/actions.ts,
// which run the RPC (vendor role, reviewer, stale-edit check, reason) and send
// the applicant's email. A raw status update skipped all of that.
