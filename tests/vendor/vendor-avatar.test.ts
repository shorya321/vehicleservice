/**
 * Vendor avatar upload (vendor audit 2026-12-04, #10).
 *
 * The old photo was deleted before the new one was uploaded, so any refused upload (the
 * bucket rejects BMP, for one) left the profile pointing at a file that no longer
 * existed. There was no type or size check on the server, and the extension came from
 * the file name. Now, like the business portal:
 * - only JPEG, PNG and WebP up to 5MB, with the extension taken from the type;
 * - upload first, point the profile at it, and only then delete the old photo;
 * - only the vendor's own avatar file is ever deleted.
 */

import { makeFakeClient, type FakeQuery } from '../vehicles/support/fake-vehicle-client'

const USER = 'c042b79b-bfab-4dc4-a531-337e73971b7e'
const BASE = 'https://example.supabase.co/storage/v1/object/public/user-uploads/'
const OWN_OLD = `${BASE}avatars/${USER}-1700000000000.png`
const SOMEONE_ELSE = `${BASE}avatars/323d626d-3e92-47af-b1ce-0beb661bfb2d-1750929624835.jpg`

let calls: FakeQuery[]
let storageOps: Array<{ op: string; path: string | string[] }>
let currentAvatar: string | null
let uploadError: unknown
let profileUpdateError: unknown

function respond(q: FakeQuery): { data: unknown; error: unknown } {
  if (q.table === 'profiles' && q.op === 'select') return { data: { avatar_url: currentAvatar }, error: null }
  if (q.table === 'profiles' && q.op === 'update') return { data: null, error: profileUpdateError }
  return { data: null, error: null }
}

function client() {
  return {
    ...makeFakeClient(respond, calls, USER),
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
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }))

import { uploadAvatar } from '@/app/vendor/account/actions'

function form(type: string, size = 1000, name = 'photo.anything'): FormData {
  const f = new FormData()
  f.set('file', new File([new Uint8Array(size)], name, { type }))
  return f
}

const profileUpdates = () => calls.filter((c) => c.table === 'profiles' && c.op === 'update')

beforeEach(() => {
  calls = []
  storageOps = []
  currentAvatar = OWN_OLD
  uploadError = null
  profileUpdateError = null
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('vendor uploadAvatar', () => {
  it('uploads first, updates the profile, then deletes the old photo', async () => {
    expect(await uploadAvatar(USER, form('image/png'))).toEqual({})
    expect(storageOps.map((s) => s.op)).toEqual(['upload', 'remove'])
    const uploaded = storageOps[0].path as string
    expect(uploaded).toMatch(new RegExp(`^avatars/${USER}-\\d+\\.png$`))
    expect(storageOps[1].path).toEqual([`avatars/${USER}-1700000000000.png`])
    expect((profileUpdates()[0].payload as { avatar_url: string }).avatar_url).toBe(`${BASE}${uploaded}`)
  })

  it('keeps the old photo when the upload is refused', async () => {
    uploadError = { message: 'mime type image/bmp is not supported' }
    expect(await uploadAvatar(USER, form('image/png'))).toEqual({ error: 'Failed to upload file' })
    expect(storageOps.map((s) => s.op)).toEqual(['upload'])
    expect(profileUpdates()).toEqual([])
  })

  it('removes the new file and keeps the old one when the profile update fails', async () => {
    profileUpdateError = { message: 'boom' }
    expect(await uploadAvatar(USER, form('image/png'))).toEqual({ error: 'Failed to update profile' })
    expect(storageOps.map((s) => s.op)).toEqual(['upload', 'remove'])
    expect(storageOps[1].path).toEqual([storageOps[0].path])
  })

  it.each([
    ['image/jpeg', 'jpg'],
    ['image/png', 'png'],
    ['image/webp', 'webp'],
  ])('accepts %s and names the file .%s whatever it was called', async (type, ext) => {
    expect(await uploadAvatar(USER, form(type, 1000, 'evil.html'))).toEqual({})
    expect(storageOps[0].path).toMatch(new RegExp(`\\.${ext}$`))
  })

  it.each(['image/bmp', 'image/svg+xml', 'image/gif', 'text/html', ''])('refuses %s before touching storage', async (type) => {
    expect(await uploadAvatar(USER, form(type))).toEqual({ error: 'Only JPEG, PNG and WebP images are allowed' })
    expect(storageOps).toEqual([])
    expect(profileUpdates()).toEqual([])
  })

  it('refuses a file over 5MB', async () => {
    expect(await uploadAvatar(USER, form('image/png', 5 * 1024 * 1024 + 1))).toEqual({
      error: 'Image size must be less than 5MB',
    })
    expect(storageOps).toEqual([])
  })

  it('refuses a request with no file', async () => {
    expect(await uploadAvatar(USER, new FormData())).toEqual({ error: 'No file provided' })
    expect(storageOps).toEqual([])
  })

  it('never deletes a file that is not the vendor\'s own avatar', async () => {
    currentAvatar = SOMEONE_ELSE
    expect(await uploadAvatar(USER, form('image/png'))).toEqual({})
    expect(storageOps.map((s) => s.op)).toEqual(['upload'])
  })

  it('works when the vendor had no photo', async () => {
    currentAvatar = null
    expect(await uploadAvatar(USER, form('image/webp'))).toEqual({})
    expect(storageOps.map((s) => s.op)).toEqual(['upload'])
  })

  it('refuses another user\'s id', async () => {
    expect(await uploadAvatar('11111111-1111-4111-8111-111111111111', form('image/png'))).toEqual({ error: 'Unauthorized' })
    expect(storageOps).toEqual([])
  })
})
