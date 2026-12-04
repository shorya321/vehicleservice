import { createAdminClient } from '@/lib/supabase/admin'
import { VEHICLE_BUCKET } from './bucket'
import { ownedVehicleImagePath, type VehicleImageRef } from './image-ownership'

export type { VehicleImageRef }

/**
 * Server-only. Removes vehicle images with the service-role client.
 *
 * Service-role is required for two reasons: the caller may be deleting a
 * legacy object under the old doubled `vehicles/vehicles/...` prefix, whose
 * first path segment is not a vendor id and therefore fails the folder-scoped
 * storage policy; and an admin deleting a vendor's vehicle is not that vendor.
 *
 * Because the service role bypasses that policy, each image is only removed when
 * it lies in its own vehicle's business folder (ownedVehicleImagePath). The URL
 * comes from `vehicles.primary_image_url`, which a vendor controls, and the
 * bucket also holds the platform's blog, cms, route and vehicle-type images.
 * Anything else is refused and logged, never deleted.
 *
 * Best-effort: a storage failure is logged, never surfaced. The database row
 * is the source of truth, and a leftover object is recoverable by a sweep
 * (scripts/sweep-orphaned-vehicle-images.ts) whereas a blocked delete is not.
 */
export async function removeVehicleImages(images: VehicleImageRef[]): Promise<void> {
  const paths = new Set<string>()

  for (const { url, businessId } of images) {
    if (!url) continue

    const path = ownedVehicleImagePath(url, businessId)

    if (path) {
      paths.add(path)
    } else {
      console.error('Refusing to delete a vehicle image outside its owner folder:', { url, businessId })
    }
  }

  if (paths.size === 0) return

  const { error } = await createAdminClient().storage.from(VEHICLE_BUCKET).remove([...paths])

  if (error) {
    console.error('Error removing vehicle images:', error.message)
  }
}

/** `businessId` is the business of the vehicle row the image belonged to. */
export async function removeVehicleImage(url: string, businessId: string): Promise<void> {
  return removeVehicleImages([{ url, businessId }])
}

/**
 * The images of every vehicle owned by these users, keyed by user id, each with
 * the business that owns its vehicle.
 *
 * Deleting a user cascades away their vehicles with no application code in the
 * loop: auth.users -> profiles -> vendor_applications -> vehicles, all CASCADE.
 * Callers must collect the URLs BEFORE the delete, because the cascade destroys
 * the only record of them.
 *
 * Service-role: an admin deleting a vendor is not that vendor, so RLS would
 * hide the rows.
 */
export async function getVehicleImageUrlsForUsers(
  userIds: string[]
): Promise<Map<string, VehicleImageRef[]>> {
  const byUser = new Map<string, VehicleImageRef[]>()

  if (userIds.length === 0) return byUser

  const adminClient = createAdminClient()

  const { data: applications, error: applicationsError } = await adminClient
    .from('vendor_applications')
    .select('id, user_id')
    .in('user_id', userIds)

  if (applicationsError) {
    console.error('Could not load vendor applications:', applicationsError.message)
    return byUser
  }

  if (!applications || applications.length === 0) return byUser

  const userIdByBusinessId = new Map(applications.map((a) => [a.id, a.user_id]))

  const { data: vehicles, error: vehiclesError } = await adminClient
    .from('vehicles')
    .select('business_id, primary_image_url')
    .in('business_id', applications.map((a) => a.id))

  if (vehiclesError) {
    console.error('Could not load vehicles:', vehiclesError.message)
    return byUser
  }

  for (const vehicle of vehicles ?? []) {
    if (!vehicle.primary_image_url) continue

    const userId = userIdByBusinessId.get(vehicle.business_id)
    if (!userId) continue

    byUser.set(userId, [
      ...(byUser.get(userId) ?? []),
      { url: vehicle.primary_image_url, businessId: vehicle.business_id },
    ])
  }

  return byUser
}
