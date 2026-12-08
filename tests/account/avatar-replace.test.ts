/**
 * Avatar replacement for customers, admins and admin-uploaded user photos
 * (vendor audit 2026-12-04, #10b; the vendor portal got the same fix in #10).
 *
 * The old photo was deleted before the new one was uploaded, so any refused upload (an
 * iPhone HEIC photo passes the page's image check, then the bucket refuses it) left the
 * profile pointing at a file that no longer existed. There was no type or size check on
 * the server and the extension came from the file name. The admin "upload photo for a
 * user" action never deleted the photo it replaced. Now every path:
 * - accepts only JPEG, PNG and WebP up to 5MB, extension from the type;
 * - uploads first, points the profile at it, and only then deletes the old photo;
 * - deletes only the target user's own avatar file, never a file someone else owns.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

const ME = 'c042b79b-bfab-4dc4-a531-337e73971b7e'
const TARGET = '22222222-2222-4222-8222-222222222222'
const BASE = 'https://example.supabase.co/storage/v1/object/public/user-uploads/'

let calls: FakeQuery[]
let storageOps: Array<{ op: string; path: string | string[] }>
let role: string
let currentAvatar: string | null
let uploadError: unknown
let profileUpdateError: unknown

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'profiles' && q.op === 'select') {
    const asksRole = q.columns === 'role'
    return { data: asksRole ? { role } : { avatar_url: currentAvatar }, error: null }
  }
  if (q.table === 'profiles' && q.op === 'update') return { data: null, error: profileUpdateError }
  return { data: null, error: null }
}

function client() {
  return {
    ...makeFakeClient(respond, calls, ME),
    storage: {
      from: () => ({
        upload: async (path: string) => {
          storageOps.push({ op: 'upload', path })
          return { error: uploadError }
        },
        remove: async (paths: string[]) => {
          storageOps.push({ op: 'remove', path: paths })
          return { error: null }
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: `${BASE}${path}` } }),
      }),
    },
  }
}

jest.mock('@/lib/supabase/server', () => ({ createClient: async () => client() }))
jest.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => client() }))
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))
jest.mock('@/app/admin/(shell)/users/actions/user-activity.actions', () => ({ logUserActivity: jest.fn() }))

import { uploadAvatar as uploadCustomerAvatar } from '@/app/account/actions'
import { uploadAvatar as uploadAdminAvatar } from '@/app/admin/(shell)/profile/actions'
import { uploadUserPhoto } from '@/app/admin/(shell)/users/actions/user-photo.actions'

function form(type: string, size = 1000, name = 'photo.anything'): FormData {
  const f = new FormData()
  f.set('file', new File([new Uint8Array(size)], name, { type }))
  return f
}

const profileUpdates = () => calls.filter((c) => c.table === 'profiles' && c.op === 'update')
const ops = () => storageOps.map((s) => s.op)

beforeEach(() => {
  calls = []
  storageOps = []
  role = 'admin'
  currentAvatar = null
  uploadError = null
  profileUpdateError = null
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

// Each own-photo action, with the user whose photo it replaces and how success looks.
const ownPaths = [
  ['customer', (f: FormData) => uploadCustomerAvatar(ME, f)],
  ['admin profile', (f: FormData) => uploadAdminAvatar(ME, f)],
] as const

describe.each(ownPaths)('%s avatar', (_label, upload) => {
  beforeEach(() => {
    currentAvatar = `${BASE}avatars/${ME}-1700000000000.png`
  })

  it('uploads first, updates the profile, then deletes the old photo', async () => {
    const result = await upload(form('image/png'))
    expect(result.error).toBeUndefined()
    expect(ops()).toEqual(['upload', 'remove'])
    expect(storageOps[0].path).toMatch(new RegExp(`^avatars/${ME}-\\d+\\.png$`))
    expect(storageOps[1].path).toEqual([`avatars/${ME}-1700000000000.png`])
    expect((profileUpdates()[0].payload as { avatar_url: string }).avatar_url).toBe(`${BASE}${storageOps[0].path}`)
  })

  it('keeps the old photo when the upload is refused', async () => {
    uploadError = { message: 'mime type image/heic is not supported' }
    expect(await upload(form('image/png'))).toEqual({ error: 'Failed to upload file' })
    expect(ops()).toEqual(['upload'])
    expect(profileUpdates()).toEqual([])
  })

  it('removes only the new file when the profile update fails', async () => {
    profileUpdateError = { message: 'boom' }
    expect(await upload(form('image/png'))).toEqual({ error: 'Failed to update profile' })
    expect(ops()).toEqual(['upload', 'remove'])
    expect(storageOps[1].path).toEqual([storageOps[0].path])
  })

  it.each(['image/heic', 'image/bmp', 'image/svg+xml', 'image/gif', 'text/html', ''])(
    'refuses %s before touching storage',
    async (type) => {
      expect(await upload(form(type))).toEqual({ error: 'Only JPEG, PNG and WebP images are allowed' })
      expect(storageOps).toEqual([])
      expect(profileUpdates()).toEqual([])
    }
  )

  it('refuses a file over 5MB', async () => {
    expect(await upload(form('image/jpeg', 5 * 1024 * 1024 + 1))).toEqual({ error: 'Image size must be less than 5MB' })
    expect(storageOps).toEqual([])
  })

  it('names the file by its type, not its name', async () => {
    await upload(form('image/webp', 1000, 'evil.html'))
    expect(storageOps[0].path).toMatch(/\.webp$/)
  })

  it('never deletes a file that is not this user\'s own avatar', async () => {
    currentAvatar = `${BASE}avatars/${TARGET}-1700000000000.png`
    expect((await upload(form('image/png'))).error).toBeUndefined()
    expect(ops()).toEqual(['upload'])
  })

  it('refuses a request with no file', async () => {
    expect(await upload(new FormData())).toEqual({ error: 'No file provided' })
    expect(storageOps).toEqual([])
  })
})

describe('customer avatar result', () => {
  it('still returns the new URL the page shows', async () => {
    const result = await uploadCustomerAvatar(ME, form('image/png'))
    expect(result.url).toBe(`${BASE}${storageOps[0].path}`)
  })

  it('refuses another user\'s id', async () => {
    expect(await uploadCustomerAvatar(TARGET, form('image/png'))).toEqual({ error: 'Unauthorized' })
    expect(storageOps).toEqual([])
  })
})

describe('admin uploads a photo for a user', () => {
  it('stores it under the user, then deletes the photo it replaced', async () => {
    currentAvatar = `${BASE}avatars/${TARGET}-1700000000000.jpg`
    expect(await uploadUserPhoto(TARGET, form('image/jpeg'))).toEqual({})
    expect(ops()).toEqual(['upload', 'remove'])
    expect(storageOps[0].path).toMatch(new RegExp(`^avatars/${TARGET}-\\d+\\.jpg$`))
    expect(storageOps[1].path).toEqual([`avatars/${TARGET}-1700000000000.jpg`])
    const update = profileUpdates()[0]
    expect(update.filters).toEqual([['eq', 'id', TARGET]])
  })

  it('keeps the user\'s photo when the upload is refused', async () => {
    currentAvatar = `${BASE}avatars/${TARGET}-1700000000000.jpg`
    uploadError = { message: 'refused' }
    expect(await uploadUserPhoto(TARGET, form('image/png'))).toEqual({ error: 'Failed to upload file' })
    expect(ops()).toEqual(['upload'])
  })

  it('refuses a type the bucket would refuse', async () => {
    expect(await uploadUserPhoto(TARGET, form('image/heic'))).toEqual({ error: 'Only JPEG, PNG and WebP images are allowed' })
    expect(storageOps).toEqual([])
  })

  it('refuses non-admins', async () => {
    role = 'customer'
    expect(await uploadUserPhoto(TARGET, form('image/png'))).toEqual({ error: 'Only admins can upload user photos' })
    expect(storageOps).toEqual([])
  })
})
