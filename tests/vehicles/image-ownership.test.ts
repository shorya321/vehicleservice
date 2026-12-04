/**
 * ownedVehicleImagePath decides which storage objects the service-role client may delete.
 *
 * Vehicle image deletion runs with the service role, which ignores the storage policy
 * that scopes each vendor to its own folder. The path used to be derived from any URL
 * containing `/vehicles/`, and the URL comes from `vehicles.primary_image_url`, which a
 * vendor sets. So a vendor could point a vehicle at another vendor's photo, or at the
 * platform's blog/cms/routes images kept in the same bucket, then delete or re-image the
 * vehicle and have the server remove that object. Only our own public URL, inside the
 * owning business's folder, may now resolve to a path.
 */

import { ownedVehicleImagePath } from '@/lib/vehicles/image-ownership'

// tests/setup.ts sets NEXT_PUBLIC_SUPABASE_URL to this.
const PREFIX = 'http://127.0.0.1:9/storage/v1/object/public/vehicles/'
const OWN = '5b4d5b6f-c17e-493c-9bc6-f9d5470ccd39'
const OTHER = '7a541163-e237-4b21-99dc-23f98920f668'

describe('ownedVehicleImagePath', () => {
  it.each([
    ['a current upload', `${PREFIX}${OWN}/3f040a47-a485-4a76-bc95-4c523ed20210.jpg`, `${OWN}/3f040a47-a485-4a76-bc95-4c523ed20210.jpg`],
    ['a legacy doubled-prefix upload', `${PREFIX}vehicles/${OWN}/veh-1/photo.jpg`, `vehicles/${OWN}/veh-1/photo.jpg`],
    ['a short legacy path', `${PREFIX}vehicles/${OWN}/photo.png`, `vehicles/${OWN}/photo.png`],
  ])('accepts %s in the owner folder', (_label, url, path) => {
    expect(ownedVehicleImagePath(url, OWN)).toBe(path)
  })

  it.each([
    ['another vendor\'s photo', `${PREFIX}${OTHER}/b17c7733.jpg`],
    ['another vendor\'s legacy photo', `${PREFIX}vehicles/${OTHER}/veh-1/photo.jpg`],
    ['a blog image', `${PREFIX}blog/categories/test-category/featured.jpeg`],
    ['a cms image', `${PREFIX}cms/hero.webp`],
    ['a route image', `${PREFIX}routes/dubai-airport.jpg`],
    ['a vehicle type image', `${PREFIX}vehicle-types/sedan.jpg`],
    ['a foreign host naming the bucket', `https://attacker.example/vehicles/${OWN}/x.jpg`],
    ['a foreign host copying the full path', `https://attacker.example/storage/v1/object/public/vehicles/${OWN}/x.jpg`],
    ['another bucket on our host', `http://127.0.0.1:9/storage/v1/object/public/avatars/${OWN}/x.jpg`],
    ['a traversal out of the folder', `${PREFIX}${OWN}/../blog/x.jpg`],
    ['an encoded traversal', `${PREFIX}${OWN}/%2e%2e/blog/x.jpg`],
    ['an empty segment', `${PREFIX}${OWN}//x.jpg`],
    ['the bare folder', `${PREFIX}${OWN}/`],
    ['the folder with no slash', `${PREFIX}${OWN}`],
    ['a query string', `${PREFIX}${OWN}/x.jpg?download=1`],
    ['a fragment', `${PREFIX}${OWN}/x.jpg#a`],
    ['a backslash', `${PREFIX}${OWN}\\..\\blog\\x.jpg`],
    ['an empty string', ''],
  ])('refuses %s', (_label, url) => {
    expect(ownedVehicleImagePath(url, OWN)).toBeNull()
  })

  it('refuses when the owner is not a business id', () => {
    // A folder name such as "blog" must never act as an owner.
    expect(ownedVehicleImagePath(`${PREFIX}blog/x.jpg`, 'blog')).toBeNull()
    expect(ownedVehicleImagePath(`${PREFIX}${OWN}/x.jpg`, '')).toBeNull()
  })

  it('matches the owner id case-insensitively, as Postgres prints uuids lower-case', () => {
    expect(ownedVehicleImagePath(`${PREFIX}${OWN}/x.jpg`, OWN.toUpperCase())).toBe(`${OWN}/x.jpg`)
  })
})
