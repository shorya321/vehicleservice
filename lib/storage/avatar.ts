/**
 * Avatar upload rules for the user-uploads bucket (vendor audit 2026-12-04, #10).
 *
 * Plain module, not 'use server': action files import it.
 */

export const AVATAR_BUCKET = 'user-uploads'
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024

/** Accepted types and the extension each is stored with. No SVG: it can carry script. */
export const AVATAR_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export const AVATAR_TYPE_ERROR = 'Only JPEG, PNG and WebP images are allowed'
export const AVATAR_SIZE_ERROR = 'Image size must be less than 5MB'

/** Where a new avatar for `userId` is stored. */
export function newAvatarPath(userId: string, extension: string, now: number = Date.now()): string {
  return `avatars/${userId}-${now}.${extension}`
}

/**
 * The storage path of `url` when it is `userId`'s own avatar, else null. The URL comes
 * from the profile row, which its owner can edit, so it is never trusted to name a file
 * that belongs to someone else.
 */
export function ownAvatarPath(url: string | null | undefined, userId: string): string | null {
  if (!url) return null
  let pathname: string
  try {
    pathname = new URL(url).pathname
  } catch {
    return null
  }
  const marker = `/${AVATAR_BUCKET}/`
  const at = pathname.indexOf(marker)
  if (at === -1) return null
  const path = decodeURIComponent(pathname.slice(at + marker.length))
  const prefix = `avatars/${userId}-`
  if (!path.startsWith(prefix) || path.includes('/', prefix.length) || path.includes('..')) return null
  return path
}
