'use server'

import { bookingToday } from "@/lib/utils/timezone"
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  bulkRemovalBlockMessage,
  loadResourceWork,
  type RemovalAction,
} from '@/lib/vendor/resources/removal-guard'
import { revalidatePath } from 'next/cache'
import { driverErrorMessage } from '@/lib/vendor/drivers/errors'
import {
  LICENCE_REQUIRED_MESSAGE,
  findLicenceHolder,
  licenceConflict,
  licenceConflictMessage,
  normaliseLicence,
} from '@/lib/vendor/drivers/licence'
import { redirect } from 'next/navigation'

export interface VendorDriver {
  id: string
  vendor_id: string
  first_name: string
  last_name: string
  phone: string
  email?: string | null
  license_number: string
  license_expiry: string
  license_type?: string | null
  date_of_birth?: string | null
  address?: string | null
  city?: string | null
  country_code?: string | null
  emergency_contact_name?: string | null
  emergency_contact_phone?: string | null
  joining_date?: string | null
  employment_status?: string | null
  documents?: any
  is_available: boolean
  is_active: boolean
  notes?: string | null
  created_at: string
  updated_at: string
}

// Get current vendor ID for the logged-in user
async function getCurrentVendorId() {
  const supabase = await createClient()
  
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  
  const { data: vendor, error } = await supabase
    .from('vendor_applications')
    .select('id')
    .eq('user_id', user.id)
    .eq('status', 'approved')
    .single()
  
  if (error || !vendor) {
    throw new Error('Vendor not found or not approved')
  }
  
  return vendor.id
}

/**
 * Why these drivers cannot be deleted or terminated, or null when they can (vendor audit
 * #9): not while they still have upcoming trips or direct bookings. `vendorId` comes from
 * the login. Drivers that are not this vendor's are skipped; the write is scoped anyway.
 */
async function driverRemovalBlock(
  vendorId: string,
  driverIds: string[],
  action: RemovalAction
): Promise<string | null> {
  const supabase = await createClient()
  const { data: rows, error } = await supabase
    .from('vendor_drivers')
    .select('id, first_name, last_name')
    .eq('vendor_id', vendorId)
    .in('id', driverIds)

  if (error) {
    console.error('Driver removal check: driver lookup failed', error)
    return 'We could not check this driver, so nothing was changed. Please try again.'
  }

  const items = (rows ?? []).map((d) => ({ id: d.id, name: `${d.first_name} ${d.last_name}`.trim() }))
  if (items.length === 0) return null

  const { work, error: workError } = await loadResourceWork(
    createAdminClient(),
    vendorId,
    'driver',
    items.map((i) => i.id),
    Date.now()
  )
  if (workError) return workError
  return bulkRemovalBlockMessage('driver', action, items, work)
}

// Get all drivers for the current vendor
export async function getDrivers() {
  const supabase = await createClient()
  
  try {
    const vendorId = await getCurrentVendorId()
    
    const { data, error } = await supabase
      .from('vendor_drivers')
      .select('*')
      .eq('vendor_id', vendorId)
      .order('created_at', { ascending: false })
    
    if (error) throw error
    
    // Type-only: nullable flag/timestamp columns, read as set by the driver UI.
    return { data: data as VendorDriver[], error: null }
  } catch (error: any) {
    console.error('Error fetching drivers:', error)
    return { data: null, error: driverErrorMessage(error, 'Could not load your drivers. Please try again.') }
  }
}

// Get a single driver by ID
export async function getDriver(driverId: string) {
  const supabase = await createClient()
  
  try {
    const vendorId = await getCurrentVendorId()
    
    const { data, error } = await supabase
      .from('vendor_drivers')
      .select('*')
      .eq('id', driverId)
      .eq('vendor_id', vendorId)
      .single()
    
    if (error) throw error
    
    // Type-only: nullable flag/timestamp columns, read as set by the driver UI.
    return { data: data as VendorDriver, error: null }
  } catch (error: any) {
    console.error('Error fetching driver:', error)
    return { data: null, error: driverErrorMessage(error, 'Could not load this driver. Please try again.') }
  }
}

// Create a new driver
export async function createDriver(formData: FormData) {
  const supabase = await createClient()
  
  try {
    const vendorId = await getCurrentVendorId()

    // Licence numbers are unique across the platform and a deleted driver keeps theirs, so
    // the clash is worked out here rather than shown as database text (audit follow-up #3).
    const licence = normaliseLicence(formData.get('license_number'))
    if (!licence) return { data: null, error: LICENCE_REQUIRED_MESSAGE }

    const driverData = {
      vendor_id: vendorId,
      first_name: formData.get('first_name') as string,
      last_name: formData.get('last_name') as string,
      phone: formData.get('phone') as string,
      email: formData.get('email') as string || null,
      license_number: licence,
      license_expiry: formData.get('license_expiry') as string,
      license_type: formData.get('license_type') as string || 'regular',
      date_of_birth: formData.get('date_of_birth') as string || null,
      address: formData.get('address') as string || null,
      city: formData.get('city') as string || null,
      country_code: formData.get('country_code') as string || 'AE',
      emergency_contact_name: formData.get('emergency_contact_name') as string || null,
      emergency_contact_phone: formData.get('emergency_contact_phone') as string || null,
      joining_date: formData.get('joining_date') as string || bookingToday(),
      employment_status: formData.get('employment_status') as string || 'active',
      notes: formData.get('notes') as string || null,
      is_available: formData.get('is_available') === 'true',
      is_active: true
    }

    const conflict = licenceConflict(
      await findLicenceHolder(createAdminClient(), licence),
      vendorId
    )

    // One of this vendor's own deleted drivers: bring that row back with the new details,
    // so their past trips stay linked, instead of refusing the number forever.
    if (conflict?.kind === 'restore') {
      const { data: restored, error: restoreError } = await supabase
        .from('vendor_drivers')
        .update({ ...driverData, updated_at: new Date().toISOString() })
        .eq('id', conflict.driverId)
        .eq('vendor_id', vendorId)
        .select()
        .single()

      if (restoreError) throw restoreError

      revalidatePath('/vendor/drivers')
      return { data: restored, error: null, restored: true }
    }

    if (conflict) return { data: null, error: licenceConflictMessage(conflict) }

    const { data, error } = await supabase
      .from('vendor_drivers')
      .insert(driverData)
      .select()
      .single()
    
    if (error) throw error
    
    revalidatePath('/vendor/drivers')
    return { data, error: null }
  } catch (error: any) {
    console.error('Error creating driver:', error)
    return { data: null, error: driverErrorMessage(error, 'Could not save the driver. Please try again.') }
  }
}

// Update an existing driver
export async function updateDriver(driverId: string, formData: FormData) {
  const supabase = await createClient()
  
  try {
    const vendorId = await getCurrentVendorId()

    const licence = normaliseLicence(formData.get('license_number'))
    if (!licence) return { data: null, error: LICENCE_REQUIRED_MESSAGE }

    // Another driver's licence, current, deleted or another company's, is refused with a
    // plain message (audit follow-up #3). A deleted one is not merged into this driver.
    const holder = await findLicenceHolder(createAdminClient(), licence)
    const conflict = licenceConflict(holder, vendorId, driverId)
    if (conflict) {
      const message =
        conflict.kind === 'restore' && holder
          ? licenceConflictMessage({ kind: 'own-deleted', name: `${holder.first_name} ${holder.last_name}`.trim() })
          : licenceConflictMessage(conflict)
      return { data: null, error: message }
    }

    const updateData = {
      first_name: formData.get('first_name') as string,
      last_name: formData.get('last_name') as string,
      phone: formData.get('phone') as string,
      email: formData.get('email') as string || null,
      license_number: licence,
      license_expiry: formData.get('license_expiry') as string,
      license_type: formData.get('license_type') as string || 'regular',
      date_of_birth: formData.get('date_of_birth') as string || null,
      address: formData.get('address') as string || null,
      city: formData.get('city') as string || null,
      country_code: formData.get('country_code') as string || 'AE',
      emergency_contact_name: formData.get('emergency_contact_name') as string || null,
      emergency_contact_phone: formData.get('emergency_contact_phone') as string || null,
      employment_status: formData.get('employment_status') as string || 'active',
      notes: formData.get('notes') as string || null,
      is_available: formData.get('is_available') === 'true',
      updated_at: new Date().toISOString()
    }

    // Terminating through the edit form follows the same rule as the status menu (audit #9).
    // A driver already terminated can still have other details corrected.
    if (updateData.employment_status === 'terminated') {
      const { data: current } = await supabase
        .from('vendor_drivers')
        .select('employment_status')
        .eq('id', driverId)
        .eq('vendor_id', vendorId)
        .maybeSingle()
      if (current?.employment_status !== 'terminated') {
        const blocked = await driverRemovalBlock(vendorId, [driverId], 'terminate')
        if (blocked) return { data: null, error: blocked }
      }
    }
    
    const { data, error } = await supabase
      .from('vendor_drivers')
      .update(updateData)
      .eq('id', driverId)
      .eq('vendor_id', vendorId)
      .select()
      .single()
    
    if (error) throw error
    
    revalidatePath('/vendor/drivers')
    revalidatePath(`/vendor/drivers/${driverId}`)
    return { data, error: null }
  } catch (error: any) {
    console.error('Error updating driver:', error)
    return { data: null, error: driverErrorMessage(error, 'Could not save the driver. Please try again.') }
  }
}

// Delete a driver (soft delete by setting is_active to false)
export async function deleteDriver(driverId: string) {
  const supabase = await createClient()
  
  try {
    const vendorId = await getCurrentVendorId()

    const blocked = await driverRemovalBlock(vendorId, [driverId], 'delete')
    if (blocked) return { success: false, error: blocked }
    
    const { error } = await supabase
      .from('vendor_drivers')
      .update({ 
        is_active: false,
        employment_status: 'terminated',
        updated_at: new Date().toISOString()
      })
      .eq('id', driverId)
      .eq('vendor_id', vendorId)
    
    if (error) throw error
    
    revalidatePath('/vendor/drivers')
    return { success: true, error: null }
  } catch (error: any) {
    console.error('Error deleting driver:', error)
    return { success: false, error: driverErrorMessage(error, 'Could not delete this driver. Please try again.') }
  }
}

// Toggle driver availability
export async function toggleDriverAvailability(driverId: string, isAvailable: boolean) {
  const supabase = await createClient()
  
  try {
    const vendorId = await getCurrentVendorId()
    
    const { error } = await supabase
      .from('vendor_drivers')
      .update({ 
        is_available: isAvailable,
        updated_at: new Date().toISOString()
      })
      .eq('id', driverId)
      .eq('vendor_id', vendorId)
    
    if (error) throw error
    
    revalidatePath('/vendor/drivers')
    return { success: true, error: null }
  } catch (error: any) {
    console.error('Error toggling driver availability:', error)
    return { success: false, error: driverErrorMessage(error, 'Could not change availability. Please try again.') }
  }
}

// Update driver employment status
export async function updateDriverStatus(driverId: string, status: string) {
  const supabase = await createClient()
  
  try {
    const vendorId = await getCurrentVendorId()

    if (status === 'terminated') {
      const blocked = await driverRemovalBlock(vendorId, [driverId], 'terminate')
      if (blocked) return { success: false, error: blocked }
    }
    
    const { error } = await supabase
      .from('vendor_drivers')
      .update({ 
        employment_status: status,
        is_available: status === 'active',
        updated_at: new Date().toISOString()
      })
      .eq('id', driverId)
      .eq('vendor_id', vendorId)
    
    if (error) throw error
    
    revalidatePath('/vendor/drivers')
    return { success: true, error: null }
  } catch (error: any) {
    console.error('Error updating driver status:', error)
    return { success: false, error: driverErrorMessage(error, 'Could not change the driver status. Please try again.') }
  }
}

// Get driver statistics
export async function getDriverStats() {
  const supabase = await createClient()

  try {
    const vendorId = await getCurrentVendorId()

    const { data, error } = await supabase
      .from('vendor_drivers')
      .select('employment_status, is_available')
      .eq('vendor_id', vendorId)
      .eq('is_active', true)

    if (error) throw error

    const stats = {
      total: data.length,
      active: data.filter(d => d.employment_status === 'active').length,
      available: data.filter(d => d.is_available).length,
      onLeave: data.filter(d => d.employment_status === 'on_leave').length,
      inactive: data.filter(d => d.employment_status === 'inactive').length
    }

    return { data: stats, error: null }
  } catch (error: any) {
    console.error('Error fetching driver stats:', error)
    return { data: null, error: driverErrorMessage(error, 'Could not load driver numbers. Please try again.') }
  }
}

// Bulk delete drivers (soft delete)
export async function bulkDeleteDrivers(driverIds: string[]) {
  const supabase = await createClient()

  try {
    const vendorId = await getCurrentVendorId()

    const blocked = await driverRemovalBlock(vendorId, driverIds, 'delete')
    if (blocked) return { success: false, error: blocked }

    const { error } = await supabase
      .from('vendor_drivers')
      .update({
        is_active: false,
        employment_status: 'terminated',
        updated_at: new Date().toISOString()
      })
      .in('id', driverIds)
      .eq('vendor_id', vendorId)

    if (error) throw error

    revalidatePath('/vendor/drivers')
    return { success: true, error: null }
  } catch (error: any) {
    console.error('Error bulk deleting drivers:', error)
    return { success: false, error: driverErrorMessage(error, 'Could not delete these drivers. Please try again.') }
  }
}

// Bulk update driver status
export async function bulkUpdateDriverStatus(driverIds: string[], status: string) {
  const supabase = await createClient()

  try {
    const vendorId = await getCurrentVendorId()

    if (status === 'terminated') {
      const blocked = await driverRemovalBlock(vendorId, driverIds, 'terminate')
      if (blocked) return { success: false, error: blocked }
    }

    const { error } = await supabase
      .from('vendor_drivers')
      .update({
        employment_status: status,
        is_available: status === 'active',
        updated_at: new Date().toISOString()
      })
      .in('id', driverIds)
      .eq('vendor_id', vendorId)

    if (error) throw error

    revalidatePath('/vendor/drivers')
    return { success: true, error: null }
  } catch (error: any) {
    console.error('Error bulk updating driver status:', error)
    return { success: false, error: driverErrorMessage(error, 'Could not change the status of these drivers. Please try again.') }
  }
}

// Bulk toggle driver availability
export async function bulkToggleDriverAvailability(driverIds: string[], isAvailable: boolean) {
  const supabase = await createClient()

  try {
    const vendorId = await getCurrentVendorId()

    const { error } = await supabase
      .from('vendor_drivers')
      .update({
        is_available: isAvailable,
        updated_at: new Date().toISOString()
      })
      .in('id', driverIds)
      .eq('vendor_id', vendorId)

    if (error) throw error

    revalidatePath('/vendor/drivers')
    return { success: true, error: null }
  } catch (error: any) {
    console.error('Error bulk toggling driver availability:', error)
    return { success: false, error: driverErrorMessage(error, 'Could not change availability for these drivers. Please try again.') }
  }
}
