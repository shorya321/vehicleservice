/**
 * removeVehicleImages is the one place vehicle images are deleted, with the service role.
 * It must only ever pass storage the paths of images inside the owning business's folder.
 * See tests/vehicles/image-ownership.test.ts for why.
 */

const remove = jest.fn()
const from = jest.fn()

jest.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    storage: { from: (bucket: string) => ({ remove: (paths: string[]) => remove(bucket, paths) }) },
    from: (table: string) => from(table),
  }),
}))

import {
  getVehicleImageUrlsForUsers,
  removeVehicleImage,
  removeVehicleImages,
} from '@/lib/vehicles/server-storage'

const PREFIX = 'http://127.0.0.1:9/storage/v1/object/public/vehicles/'
const ANSHUL = '5b4d5b6f-c17e-493c-9bc6-f9d5470ccd39'
const AKSHAY = '7a541163-e237-4b21-99dc-23f98920f668'

// jest.config restores spies after every test, so this is re-created per test.
let errorSpy: jest.SpyInstance

beforeEach(() => {
  remove.mockReset().mockResolvedValue({ error: null })
  from.mockReset()
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('removeVehicleImages', () => {
  it('deletes only the images inside each owner folder', async () => {
    await removeVehicleImages([
      { url: `${PREFIX}${ANSHUL}/own.jpg`, businessId: ANSHUL },
      { url: `${PREFIX}${AKSHAY}/victim.jpg`, businessId: ANSHUL },
      { url: `${PREFIX}blog/featured.jpeg`, businessId: ANSHUL },
      { url: `https://attacker.example/vehicles/cms/hero.webp`, businessId: ANSHUL },
      { url: `${PREFIX}vehicles/${AKSHAY}/v1/legacy.jpg`, businessId: AKSHAY },
      { url: null, businessId: ANSHUL },
      { url: undefined, businessId: AKSHAY },
    ])

    expect(remove).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledWith('vehicles', [
      `${ANSHUL}/own.jpg`,
      `vehicles/${AKSHAY}/v1/legacy.jpg`,
    ])
  })

  it('logs every refused image so a sweep can find it', async () => {
    await removeVehicleImages([{ url: `${PREFIX}${AKSHAY}/victim.jpg`, businessId: ANSHUL }])

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringMatching(/outside its owner/i),
      expect.objectContaining({ url: `${PREFIX}${AKSHAY}/victim.jpg`, businessId: ANSHUL })
    )
  })

  it('never calls storage when nothing is owned', async () => {
    await removeVehicleImages([
      { url: `${PREFIX}${AKSHAY}/victim.jpg`, businessId: ANSHUL },
      { url: `${PREFIX}routes/r.jpg`, businessId: ANSHUL },
    ])

    expect(remove).not.toHaveBeenCalled()
  })

  it('deletes a shared path once', async () => {
    await removeVehicleImages([
      { url: `${PREFIX}${ANSHUL}/a.jpg`, businessId: ANSHUL },
      { url: `${PREFIX}${ANSHUL}/a.jpg`, businessId: ANSHUL },
    ])

    expect(remove).toHaveBeenCalledWith('vehicles', [`${ANSHUL}/a.jpg`])
  })

  it('stays best-effort: a storage error is logged, not thrown', async () => {
    remove.mockResolvedValue({ error: { message: 'boom' } })

    await expect(
      removeVehicleImages([{ url: `${PREFIX}${ANSHUL}/a.jpg`, businessId: ANSHUL }])
    ).resolves.toBeUndefined()
    expect(errorSpy).toHaveBeenCalledWith('Error removing vehicle images:', 'boom')
  })
})

describe('removeVehicleImage', () => {
  it('refuses another vendor\'s image', async () => {
    await removeVehicleImage(`${PREFIX}${AKSHAY}/victim.jpg`, ANSHUL)
    expect(remove).not.toHaveBeenCalled()
  })

  it('removes an own image', async () => {
    await removeVehicleImage(`${PREFIX}${ANSHUL}/old.jpg`, ANSHUL)
    expect(remove).toHaveBeenCalledWith('vehicles', [`${ANSHUL}/old.jpg`])
  })
})

describe('getVehicleImageUrlsForUsers', () => {
  it('returns each image with the business that owns the vehicle', async () => {
    from.mockImplementation((table: string) => ({
      select: () => ({
        in: () =>
          Promise.resolve(
            table === 'vendor_applications'
              ? { data: [{ id: ANSHUL, user_id: 'user-anshul' }], error: null }
              : {
                  data: [
                    { business_id: ANSHUL, primary_image_url: `${PREFIX}${ANSHUL}/a.jpg` },
                    { business_id: ANSHUL, primary_image_url: null },
                  ],
                  error: null,
                }
          ),
      }),
    }))

    const result = await getVehicleImageUrlsForUsers(['user-anshul'])

    expect(result.get('user-anshul')).toEqual([{ url: `${PREFIX}${ANSHUL}/a.jpg`, businessId: ANSHUL }])
  })
})
