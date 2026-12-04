import { VEHICLE_BUCKET } from './bucket'

/**
 * A vehicle image and the business that owns the vehicle it belongs to.
 *
 * `businessId` must come from the vehicle row in the database, never from the client:
 * it is what decides which folder the image may be deleted from.
 */
export interface VehicleImageRef {
  url: string | null | undefined
  businessId: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Characters that never appear in an uploaded path and could escape the folder. */
const UNSAFE = /[?#%\\]/

/** `{supabase}/storage/v1/object/public/vehicles/`, or null when unconfigured. */
function publicBucketPrefix(): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!base) return null
  return `${base.replace(/\/+$/, '')}/storage/v1/object/public/${VEHICLE_BUCKET}/`
}

/**
 * The storage path of `url` if, and only if, it is one of `businessId`'s own vehicle
 * images in this project's bucket. Otherwise null.
 *
 * Vehicle images are deleted with the service role, which ignores the storage policy
 * that keeps each vendor in its own folder, and the URL comes from
 * `vehicles.primary_image_url`, which the vendor sets. The `vehicles` bucket also holds
 * the platform's blog, cms, route and vehicle-type images. So a path is only trusted
 * when the URL is our own public URL and the path sits in the owner's folder:
 *   - `{businessId}/{file}` (every upload since signVehicleImageUpload), or
 *   - `vehicles/{businessId}/{...}` (legacy doubled prefix).
 */
export function ownedVehicleImagePath(url: string, businessId: string): string | null {
  const prefix = publicBucketPrefix()

  if (!prefix || !url.startsWith(prefix) || !UUID.test(businessId)) {
    return null
  }

  const path = url.slice(prefix.length)

  if (UNSAFE.test(path)) {
    return null
  }

  const segments = path.split('/')

  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return null
  }

  const owner = businessId.toLowerCase()
  const isCurrent = segments.length >= 2 && segments[0].toLowerCase() === owner
  const isLegacy =
    segments.length >= 3 && segments[0] === VEHICLE_BUCKET && segments[1].toLowerCase() === owner

  return isCurrent || isLegacy ? path : null
}

/**
 * Whether a vehicle may be saved with `url` as its image: none, the image it already
 * has, or a fresh upload in the owning business's folder. Anything else would let a
 * vendor point a vehicle at another vendor's photo or the platform's own images.
 */
export function isAcceptableVehicleImageUrl(
  url: string | null,
  businessId: string,
  currentUrl?: string | null
): boolean {
  if (url === null) return true
  if (currentUrl && url === currentUrl) return true
  return ownedVehicleImagePath(url, businessId) !== null
}

export const FOREIGN_IMAGE_ERROR =
  'That image could not be verified. Please upload the image again.'
