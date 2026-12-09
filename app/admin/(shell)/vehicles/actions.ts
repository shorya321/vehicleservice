"use server"

import { createClient } from "@/lib/supabase/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { revalidatePath } from "next/cache"
import { removeVehicleImage, removeVehicleImages } from "@/lib/vehicles/server-storage"
import { FOREIGN_IMAGE_ERROR, isAcceptableVehicleImageUrl } from "@/lib/vehicles/image-ownership"
import {
  adminVehicleMutationSchema,
  firstIssueMessage,
  type AdminVehicleMutationInput,
} from "@/lib/vehicles/schema"
import { resolveLuggageCapacity } from "@/lib/vehicles/capacity"
import { loadValidatedVehicleType } from "@/lib/vehicles/type-validation"
import { deleteUnusedVehicles, vehicleMoveBlockMessage } from "./vehicle-delete-guard"
import { dbRefusalMessage } from "@/lib/admin/actions/db-refusal"

/** Postgres no_data_found from .single(): the row is gone. */
const ROW_NOT_FOUND = 'PGRST116'

/**
 * A refused vehicle save, in words the admin can act on (admin audit #4 batch 2). The
 * form checks year and seats first; the database rules are the backstop.
 */
function vehicleSaveMessage(label: string, error: unknown, registrationNumber: string, fallback: string): string {
  return dbRefusalMessage(label, error, fallback, {
    unique: {
      vehicles_registration_number_key: `A vehicle with registration number ${registrationNumber} is already registered.`,
    },
    check: {
      vehicles_year_check: 'The year must be between 1900 and next year.',
      vehicles_seats_check: 'Seats must be between 1 and 20.',
    },
    foreignKey: 'The selected vendor, category or vehicle type no longer exists. Refresh the page and try again.',
  })
}

async function requireAdmin(
  supabase: Awaited<ReturnType<typeof createClient>>
): Promise<string | null> {
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return 'Unauthorized'
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  return profile?.role === 'admin' ? null : 'Only admins can manage vehicles'
}

export interface AdminVehicleFilters {
  search?: string
  vendorId?: string | 'all'
  categoryId?: string | 'all'
  vehicleTypeId?: string | 'all'
  status?: 'all' | 'available' | 'unavailable'
  fuelType?: 'all' | 'petrol' | 'diesel' | 'electric' | 'hybrid'
  transmission?: 'all' | 'manual' | 'automatic'
  seats?: number
  page?: number
  limit?: number
}

export type AdminVehicleFormData = AdminVehicleMutationInput

export async function getAdminVehicles(filters: AdminVehicleFilters) {
  const supabase = await createClient()
  
  const page = filters.page || 1
  const limit = filters.limit || 10
  const from = (page - 1) * limit
  const to = from + limit - 1

  let query = supabase
    .from('vehicles')
    .select(`
      *,
      category:vehicle_categories(*),
      vehicle_type:vehicle_types(*),
      vendor:vendor_applications(
        id,
        business_name,
        business_email,
        user:profiles!vendor_applications_user_id_fkey(
          full_name,
          email
        )
      )
    `, { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to)

  // Search filter
  if (filters.search) {
    query = query.or(`make.ilike.%${filters.search}%,model.ilike.%${filters.search}%,registration_number.ilike.%${filters.search}%`)
  }

  // Vendor filter
  if (filters.vendorId && filters.vendorId !== 'all') {
    query = query.eq('business_id', filters.vendorId)
  }

  // Status filter
  if (filters.status === 'available') {
    query = query.eq('is_available', true)
  } else if (filters.status === 'unavailable') {
    query = query.eq('is_available', false)
  }

  // Category filter
  if (filters.categoryId && filters.categoryId !== 'all') {
    query = query.eq('category_id', filters.categoryId)
  }

  // Fuel type filter
  if (filters.fuelType && filters.fuelType !== 'all') {
    query = query.eq('fuel_type', filters.fuelType)
  }

  // Transmission filter
  if (filters.transmission && filters.transmission !== 'all') {
    query = query.eq('transmission', filters.transmission)
  }

  // Vehicle type filter
  if (filters.vehicleTypeId && filters.vehicleTypeId !== 'all') {
    query = query.eq('vehicle_type_id', filters.vehicleTypeId)
  }

  // Seats filter
  if (filters.seats) {
    query = query.eq('seats', filters.seats)
  }

  const { data: vehicles, error, count } = await query

  if (error) {
    console.error('Error fetching vehicles:', error)
    return { vehicles: [], total: 0, page, totalPages: 0 }
  }

  const total = count || 0
  const totalPages = Math.ceil(total / limit)

  return {
    vehicles: vehicles || [],
    total,
    page,
    totalPages,
  }
}

export async function getVendors() {
  const supabase = await createClient()
  
  const { data, error } = await supabase
    .from('vendor_applications')
    .select(`
      id,
      business_name,
      business_email,
      application_status:status,
      user:profiles!vendor_applications_user_id_fkey(
        full_name,
        email
      )
    `)
    .eq('status', 'approved')
    .order('business_name')

  if (error) {
    console.error('Error fetching vendors:', error)
    return { vendors: [] }
  }

  return { vendors: data || [] }
}

export async function getAdminVehicle(id: string) {
  const supabase = await createClient()
  
  const { data, error } = await supabase
    .from('vehicles')
    .select(`
      *,
      category:vehicle_categories(*),
      vehicle_type:vehicle_types(*),
      vendor:vendor_applications(
        id,
        business_name,
        business_email,
        user:profiles!vendor_applications_user_id_fkey(
          full_name,
          email
        )
      )
    `)
    .eq('id', id)
    .single()

  if (error) {
    console.error('Error fetching vehicle:', error)
    return { error: error.message }
  }

  return { vehicle: data }
}

export async function createAdminVehicle(formData: AdminVehicleFormData) {
  const parsed = adminVehicleMutationSchema.safeParse(formData)

  if (!parsed.success) {
    return { error: firstIssueMessage(parsed.error) }
  }

  const vehicle = parsed.data
  const supabase = await createClient()

  const authError = await requireAdmin(supabase)
  if (authError) {
    return { error: authError }
  }

  // The admin form uploads into the selected vendor's folder; nothing else is accepted.
  if (!isAcceptableVehicleImageUrl(vehicle.primaryImageUrl, vehicle.business_id)) {
    return { error: FOREIGN_IMAGE_ERROR }
  }

  const typeCheck = await loadValidatedVehicleType(supabase, vehicle)

  if ('error' in typeCheck) {
    return { error: typeCheck.error }
  }

  const { data, error } = await supabase
    .from('vehicles')
    .insert([{
      business_id: vehicle.business_id,
      make: vehicle.make,
      model: vehicle.model,
      year: vehicle.year,
      registration_number: vehicle.registration_number,
      category_id: vehicle.category_id,
      vehicle_type_id: vehicle.vehicle_type_id,
      fuel_type: vehicle.fuel_type || null,
      transmission: vehicle.transmission || null,
      seats: vehicle.seats || null,
      luggage_capacity: resolveLuggageCapacity(vehicle.luggage_capacity, typeCheck.type),
      is_available: vehicle.is_available,
      primary_image_url: vehicle.primaryImageUrl,
    }])
    .select()
    .single()

  if (error) {
    return {
      error: vehicleSaveMessage('createAdminVehicle', error, vehicle.registration_number, 'Could not create the vehicle. Please try again.'),
    }
  }

  revalidatePath('/admin/vehicles')
  revalidatePath('/vendor/vehicles')
  return { data }
}

export async function updateAdminVehicle(id: string, formData: AdminVehicleFormData) {
  const parsed = adminVehicleMutationSchema.safeParse(formData)

  if (!parsed.success) {
    return { error: firstIssueMessage(parsed.error) }
  }

  const vehicle = parsed.data
  const supabase = await createClient()

  const authError = await requireAdmin(supabase)
  if (authError) {
    return { error: authError }
  }

  const typeCheck = await loadValidatedVehicleType(supabase, vehicle)

  if ('error' in typeCheck) {
    return { error: typeCheck.error }
  }

  // Read the stored image rather than trusting the client's copy of it.
  const { data: existing, error: fetchError } = await supabase
    .from('vehicles')
    .select('primary_image_url, business_id')
    .eq('id', id)
    .single()

  if (fetchError) {
    console.error('[admin] updateAdminVehicle load failed:', fetchError)
    return {
      error:
        fetchError.code === ROW_NOT_FOUND
          ? 'This vehicle no longer exists. Refresh the page.'
          : 'Could not update the vehicle. Please try again.',
    }
  }

  // The image it already has, none, or a fresh upload in the selected vendor's folder.
  if (!isAcceptableVehicleImageUrl(vehicle.primaryImageUrl, vehicle.business_id, existing.primary_image_url)) {
    return { error: FOREIGN_IMAGE_ERROR }
  }

  // Moving to another vendor would leave the current vendor's upcoming trips on a car
  // they no longer own. The form locks the vendor on edit; this guards the action itself.
  if (vehicle.business_id !== existing.business_id) {
    const moveBlock = await vehicleMoveBlockMessage(
      createAdminClient(),
      id,
      `${vehicle.make} ${vehicle.model} (${vehicle.registration_number})`
    )
    if (moveBlock) return { error: moveBlock }
  }

  const { data, error } = await supabase
    .from('vehicles')
    .update({
      business_id: vehicle.business_id,
      make: vehicle.make,
      model: vehicle.model,
      year: vehicle.year,
      registration_number: vehicle.registration_number,
      category_id: vehicle.category_id,
      vehicle_type_id: vehicle.vehicle_type_id,
      fuel_type: vehicle.fuel_type || null,
      transmission: vehicle.transmission || null,
      seats: vehicle.seats || null,
      luggage_capacity: resolveLuggageCapacity(vehicle.luggage_capacity, typeCheck.type),
      is_available: vehicle.is_available,
      primary_image_url: vehicle.primaryImageUrl,
    })
    .eq('id', id)
    .select()
    .single()

  if (error) {
    return {
      error: vehicleSaveMessage('updateAdminVehicle', error, vehicle.registration_number, 'Could not update the vehicle. Please try again.'),
    }
  }

  const previousImage = existing?.primary_image_url

  // Owned by the business the vehicle had before this update, which may differ if the
  // admin moved it to another vendor.
  if (previousImage && previousImage !== vehicle.primaryImageUrl) {
    await removeVehicleImage(previousImage, existing.business_id)
  }

  revalidatePath('/admin/vehicles')
  revalidatePath(`/admin/vehicles/${id}/edit`)
  revalidatePath('/vendor/vehicles')
  return { data }
}

export async function deleteAdminVehicle(id: string) {
  const supabase = await createClient()

  // Check if user is admin
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profile?.role !== 'admin') {
    return { error: 'Only admins can delete vehicles' }
  }

  // Refuses a vehicle with any trip (vendor audit #9); images come from the deleted rows.
  const result = await deleteUnusedVehicles(supabase, createAdminClient(), [id], 'single')
  if ('error' in result) {
    return { error: result.error }
  }

  // Only after the row is gone, so a failed delete never destroys a live image.
  const [gone] = result.deleted
  if (gone?.url) {
    await removeVehicleImage(gone.url, gone.businessId)
  }

  revalidatePath('/admin/vehicles')
  revalidatePath('/vendor/vehicles')
  return { success: true }
}

export async function toggleAdminVehicleAvailability(id: string, isAvailable: boolean) {
  const supabase = await createClient()

  // Check if user is admin
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profile?.role !== 'admin') {
    return { error: 'Only admins can update vehicle availability' }
  }

  const { error } = await supabase
    .from('vehicles')
    .update({ is_available: isAvailable })
    .eq('id', id)

  if (error) {
    return { error: dbRefusalMessage('toggleAdminVehicleAvailability', error, 'Could not change the availability. Please try again.') }
  }

  revalidatePath('/admin/vehicles')
  revalidatePath('/vendor/vehicles')
  return { success: true }
}

export async function bulkDeleteAdminVehicles(ids: string[]) {
  const supabase = await createClient()

  // Check if user is admin
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profile?.role !== 'admin') {
    return { error: 'Only admins can delete vehicles' }
  }

  // Refuses an empty, oversized or malformed list (a Server Action is a public
  // endpoint), and the whole selection if any vehicle has a trip (vendor audit #9).
  // The URLs come from the rows actually deleted, so a survivor's image is never
  // removed out from under it.
  const result = await deleteUnusedVehicles(supabase, createAdminClient(), ids, 'bulk')
  if ('error' in result) {
    return { error: result.error }
  }

  // Best-effort, and only after the rows are gone.
  await removeVehicleImages(result.deleted)

  revalidatePath('/admin/vehicles')
  revalidatePath('/vendor/vehicles')
  return { success: true }
}

export async function bulkToggleAdminAvailability(ids: string[], isAvailable: boolean) {
  const supabase = await createClient()

  // Check if user is admin
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return { error: 'Unauthorized' }
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single()

  if (profile?.role !== 'admin') {
    return { error: 'Only admins can update vehicle availability' }
  }

  const { error } = await supabase
    .from('vehicles')
    .update({ is_available: isAvailable })
    .in('id', ids)

  if (error) {
    return {
      error: dbRefusalMessage(
        'bulkToggleAdminAvailability',
        error,
        'Could not change the availability of these vehicles. Please try again.'
      ),
    }
  }

  revalidatePath('/admin/vehicles')
  revalidatePath('/vendor/vehicles')
  return { success: true }
}