"use server"

import { createClient } from "@/lib/supabase/server"
import { Vehicle, VehicleFilters } from "@/lib/types/vehicle"
import { VehicleCategory } from "@/lib/types/vehicle-category"
import { removeVehicleImage, removeVehicleImages } from "@/lib/vehicles/server-storage"
import { FOREIGN_IMAGE_ERROR, isAcceptableVehicleImageUrl } from "@/lib/vehicles/image-ownership"
import {
  firstIssueMessage,
  vehicleMutationSchema,
  type VehicleMutationInput,
} from "@/lib/vehicles/schema"
import { resolveLuggageCapacity } from "@/lib/vehicles/capacity"
import { loadValidatedVehicleType } from "@/lib/vehicles/type-validation"
import { revalidatePath } from "next/cache"
import { createAdminClient } from "@/lib/supabase/admin"
import {
  BULK_REFUSED_PREFIX,
  REMOVAL_CHECK_FAILED,
  bulkRemovalBlockMessage,
  loadResourceWork,
  removalBlockMessage,
} from "@/lib/vendor/resources/removal-guard"

/** Postgres unique_violation. */
const UNIQUE_VIOLATION = '23505'
/** Postgres foreign_key_violation. */
const FOREIGN_KEY_VIOLATION = '23503'
const VEHICLE_NOT_FOUND = 'Vehicle not found. Refresh the page and try again.'
const VEHICLE_IN_USE =
  'One of these vehicles has trip history, so it cannot be deleted. Switch off Available to retire it instead.'

function toUserFacingError(
  error: { code?: string; message: string },
  registrationNumber: string
): string {
  if (error.code === UNIQUE_VIOLATION && error.message.includes('registration_number')) {
    return `A vehicle with registration number ${registrationNumber} is already registered.`
  }

  return error.message
}

export async function getVehicles(businessId: string, filters: VehicleFilters): Promise<{
  vehicles: (Vehicle & { category?: VehicleCategory | null })[]
  total: number
  page: number
  totalPages: number
}> {
  const supabase = await createClient()
  
  const page = filters.page || 1
  const limit = filters.limit || 10
  const from = (page - 1) * limit
  const to = from + limit - 1

  let query = supabase
    .from('vehicles')
    .select(`
      *,
      category:vehicle_categories(*)
    `, { count: 'exact' })
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .range(from, to)

  // Search filter
  if (filters.search) {
    query = query.or(`make.ilike.%${filters.search}%,model.ilike.%${filters.search}%,registration_number.ilike.%${filters.search}%`)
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
    totalPages
  }
}

export async function toggleVehicleAvailability(
  vehicleId: string,
  businessId: string,
  isAvailable: boolean
): Promise<{ success?: boolean; error?: string }> {
  const supabase = await createClient()

  try {
    const { error } = await supabase
      .from('vehicles')
      .update({ is_available: isAvailable })
      .eq('id', vehicleId)
      .eq('business_id', businessId)

    if (error) {
      console.error('Error updating vehicle availability:', error)
      return { error: error.message }
    }

    revalidatePath('/vendor/vehicles')
    return { success: true }
  } catch (error) {
    console.error('Unexpected error:', error)
    return { error: 'An unexpected error occurred' }
  }
}

export async function deleteVehicle(vehicleId: string, businessId: string): Promise<{ success?: boolean; error?: string }> {
  return removeVehicles([vehicleId], businessId, 'single')
}

export async function bulkDeleteVehicles(vehicleIds: string[], businessId: string): Promise<{ success?: boolean; error?: string }> {
  return removeVehicles(vehicleIds, businessId, 'bulk')
}

/**
 * Deletes vehicles that were never used (vendor audit #9). A vehicle with an upcoming trip
 * must have it moved first; one with any trip history is kept, so the record of which car
 * did a trip survives, and is retired with Available. A selection is refused as a whole.
 *
 * The vendor is taken from the login: `businessId` comes from the browser, and the trip
 * check reads with the service role, so trusting it would reveal another vendor's trips.
 */
async function removeVehicles(
  vehicleIds: string[],
  businessId: string,
  mode: 'single' | 'bulk'
): Promise<{ success?: boolean; error?: string }> {
  const supabase = await createClient()

  try {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'You need to sign in again.' }

    const { data: vendorApp } = await supabase
      .from('vendor_applications')
      .select('id')
      .eq('user_id', user.id)
      .single()

    if (!vendorApp || vendorApp.id !== businessId) {
      return { error: VEHICLE_NOT_FOUND }
    }
    const vendorId = vendorApp.id

    // Read names and image URLs first: once the rows are gone they are unrecoverable and
    // the storage objects would be orphaned.
    const { data: existing, error: readError } = await supabase
      .from('vehicles')
      .select('id, make, model, registration_number, primary_image_url, business_id')
      .in('id', vehicleIds)
      .eq('business_id', vendorId)

    if (readError) {
      console.error('Error reading vehicles to delete:', readError)
      return { error: REMOVAL_CHECK_FAILED }
    }
    const rows = existing ?? []
    if (rows.length === 0) return { error: VEHICLE_NOT_FOUND }

    const items = rows.map((v) => ({ id: v.id, name: `${v.make} ${v.model} (${v.registration_number})` }))
    const { work, error: workError } = await loadResourceWork(
      createAdminClient(),
      vendorId,
      'vehicle',
      items.map((i) => i.id),
      Date.now()
    )
    if (workError) return { error: workError }

    const blocked = bulkRemovalBlockMessage('vehicle', 'delete', items, work)
    if (blocked) return { error: blocked }

    const ids = items.map((i) => i.id)
    const { error } = await supabase
      .from('vehicles')
      .delete()
      .in('id', ids)
      .eq('business_id', vendorId)

    if (error) {
      console.error('Error deleting vehicles:', error)
      // A direct booking added between the check and the delete. Never show the raw text.
      if (error.code === FOREIGN_KEY_VIOLATION) {
        return {
          error: items.length === 1
            ? removalBlockMessage('vehicle', 'delete', items[0].name, [{ ref: '', upcoming: false }]) ?? VEHICLE_IN_USE
            : `${BULK_REFUSED_PREFIX} ${VEHICLE_IN_USE}`,
        }
      }
      return { error: 'The vehicle could not be deleted. Please try again.' }
    }

    // Only after the rows are gone, so a failed delete never destroys a live image.
    if (mode === 'single') {
      if (rows[0].primary_image_url) await removeVehicleImage(rows[0].primary_image_url, rows[0].business_id)
    } else {
      await removeVehicleImages(rows.map((v) => ({ url: v.primary_image_url, businessId: v.business_id })))
    }

    // Calendar blocks point at the vehicle by id with no foreign key, so they would outlive
    // it. Not fatal: the vehicle is already gone and the blocks reference nothing usable.
    const { error: blockError } = await supabase
      .from('resource_unavailability')
      .delete()
      .eq('vendor_id', vendorId)
      .eq('resource_type', 'vehicle')
      .in('resource_id', ids)
    if (blockError) console.error('Deleted vehicles but not their calendar blocks:', blockError)

    revalidatePath('/vendor/vehicles')
    return { success: true }
  } catch (error) {
    console.error('Unexpected error:', error)
    return { error: 'An unexpected error occurred' }
  }
}

export async function bulkToggleAvailability(
  vehicleIds: string[], 
  businessId: string, 
  isAvailable: boolean
): Promise<{ success?: boolean; error?: string }> {
  const supabase = await createClient()

  try {
    const { error } = await supabase
      .from('vehicles')
      .update({ is_available: isAvailable })
      .in('id', vehicleIds)
      .eq('business_id', businessId)

    if (error) {
      console.error('Error updating vehicles availability:', error)
      return { error: error.message }
    }

    revalidatePath('/vendor/vehicles')
    return { success: true }
  } catch (error) {
    console.error('Unexpected error:', error)
    return { error: 'An unexpected error occurred' }
  }
}

export async function createVehicle(
  businessId: string,
  data: VehicleMutationInput
): Promise<{ success?: boolean; error?: string }> {
  const parsed = vehicleMutationSchema.safeParse(data)

  if (!parsed.success) {
    return { error: firstIssueMessage(parsed.error) }
  }

  const vehicle = parsed.data

  // Only a fresh upload in this vendor's own folder. RLS already pins business_id
  // to the caller's own application, so this pins the image to the same owner.
  if (!isAcceptableVehicleImageUrl(vehicle.primaryImageUrl, businessId)) {
    return { error: FOREIGN_IMAGE_ERROR }
  }

  const supabase = await createClient()

  const typeCheck = await loadValidatedVehicleType(supabase, vehicle)

  if ('error' in typeCheck) {
    return { error: typeCheck.error }
  }

  try {
    const { error } = await supabase.from('vehicles').insert({
      business_id: businessId,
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

    if (error) {
      console.error('Error creating vehicle:', error)
      return { error: toUserFacingError(error, vehicle.registration_number) }
    }

    revalidatePath('/vendor/vehicles')
    return { success: true }
  } catch (error) {
    console.error('Unexpected error:', error)
    return { error: 'An unexpected error occurred' }
  }
}

export async function updateVehicle(
  vehicleId: string,
  businessId: string,
  data: VehicleMutationInput
): Promise<{ success?: boolean; error?: string }> {
  const parsed = vehicleMutationSchema.safeParse(data)

  if (!parsed.success) {
    return { error: firstIssueMessage(parsed.error) }
  }

  const vehicle = parsed.data
  const supabase = await createClient()

  const typeCheck = await loadValidatedVehicleType(supabase, vehicle)

  if ('error' in typeCheck) {
    return { error: typeCheck.error }
  }

  try {
    // Read the stored image rather than trusting the client's copy of it.
    const { data: existing, error: fetchError } = await supabase
      .from('vehicles')
      .select('primary_image_url, business_id')
      .eq('id', vehicleId)
      .eq('business_id', businessId)
      .single()

    if (fetchError) {
      console.error('Error loading vehicle:', fetchError)
      return { error: fetchError.message }
    }

    // The image it already has, none, or a fresh upload in its own folder.
    if (!isAcceptableVehicleImageUrl(vehicle.primaryImageUrl, existing.business_id, existing.primary_image_url)) {
      return { error: FOREIGN_IMAGE_ERROR }
    }

    const { error } = await supabase
      .from('vehicles')
      .update({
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
      .eq('id', vehicleId)
      .eq('business_id', businessId)

    if (error) {
      console.error('Error updating vehicle:', error)
      return { error: toUserFacingError(error, vehicle.registration_number) }
    }

    const previousImage = existing?.primary_image_url

    if (previousImage && previousImage !== vehicle.primaryImageUrl) {
      await removeVehicleImage(previousImage, existing.business_id)
    }

    revalidatePath('/vendor/vehicles')
    revalidatePath(`/vendor/vehicles/${vehicleId}/edit`)
    return { success: true }
  } catch (error) {
    console.error('Unexpected error:', error)
    return { error: 'An unexpected error occurred' }
  }
}

export async function getVehicleCategories(): Promise<{ data?: VehicleCategory[]; error?: string }> {
  const supabase = await createClient()
  
  const { data, error } = await supabase
    .from('vehicle_categories')
    .select('*')
    .order('sort_order')

  if (error) {
    console.error('Error fetching vehicle categories:', error)
    return { error: error.message }
  }

  return { data }
}


export async function getVehicleTypesByCategory(categoryId: string) {
  const supabase = await createClient()
  
  const { data, error } = await supabase
    .from('vehicle_types')
    .select('*')
    .eq('category_id', categoryId)
    .eq('is_active', true)
    .order('sort_order', { ascending: true })

  if (error) {
    console.error('Error fetching vehicle types:', error)
    return []
  }

  return data || []
}