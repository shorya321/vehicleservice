'use server'

import { createClient } from '@/lib/supabase/server'

export interface ZoneDetails {
  id: string
  name: string
  slug: string
  description: string | null
  sortOrder: number
  isActive: boolean
}

export interface DestinationZone {
  id: string
  name: string
  slug: string
  description: string | null
  basePrice: number
  currency: string | null
}

export interface PopularRoute {
  id: string
  routeName: string
  destinationName: string
  destinationCity: string | null
  distance: number | null
  duration: number | null
}

export async function getZoneBySlug(slug: string): Promise<ZoneDetails | null> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('zones')
    .select('*')
    .eq('slug', slug)
    .eq('is_active', true)
    .single()

  if (error) {
    console.error('Error fetching zone:', error)
    return null
  }

  return {
    id: data.id,
    name: data.name,
    slug: data.slug,
    description: data.description,
    sortOrder: data.sort_order ?? 0,
    isActive: data.is_active ?? true
  }
}

/**
 * How many active pickup/drop-off points the zone has. The page shows only this number,
 * so ask for a count: reading the rows timed out on big zones (some hold 8,000+) and a
 * normal read stops at 1,000 rows, which under-reported every large zone.
 */
export async function getZoneLocationCount(zoneId: string): Promise<number> {
  const supabase = await createClient()

  const { count, error } = await supabase
    .from('locations')
    .select('id', { count: 'exact', head: true })
    .eq('zone_id', zoneId)
    .eq('is_active', true)

  if (error) {
    console.error('Error counting zone locations:', error)
    return 0
  }

  return count ?? 0
}

export async function getDestinationZones(fromZoneId: string): Promise<DestinationZone[]> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('zone_pricing')
    .select(`
      *,
      to_zone:zones!zone_pricing_to_zone_id_fkey(
        id,
        name,
        slug,
        description,
        is_active
      )
    `)
    .eq('from_zone_id', fromZoneId)
    .neq('to_zone_id', fromZoneId)  // Exclude self-transfers
    .eq('is_active', true)
    .order('base_price')

  if (error) {
    console.error('Error fetching destination zones:', error)
    return []
  }

  // A price can point at a zone that is turned off. Visitors cannot read that zone, so
  // it arrives as null; admins can, so it arrives inactive. Neither is a destination.
  return data.flatMap(pricing => {
    const toZone = pricing.to_zone
    if (!toZone || toZone.is_active === false) return []
    return [{
      id: toZone.id,
      name: toZone.name,
      slug: toZone.slug,
      description: toZone.description,
      basePrice: pricing.base_price,
      currency: pricing.currency
    }]
  })
}

export async function getPopularRoutesFromZone(zoneId: string): Promise<PopularRoute[]> {
  const supabase = await createClient()

  // First get locations in this zone
  const { data: locations } = await supabase
    .from('locations')
    .select('id')
    .eq('zone_id', zoneId)

  if (!locations || locations.length === 0) {
    return []
  }

  const locationIds = locations.map(l => l.id)

  // Get routes from these locations
  const { data: routes, error } = await supabase
    .from('routes')
    .select(`
      id,
      route_name,
      distance_km,
      estimated_duration_minutes,
      destination_location:locations!routes_destination_location_id_fkey(
        name,
        city
      )
    `)
    .in('origin_location_id', locationIds)
    .eq('is_active', true)
    .eq('is_popular', true)
    .limit(6)

  if (error) {
    console.error('Error fetching popular routes:', error)
    return []
  }

  return routes.map(route => ({
    id: route.id,
    routeName: route.route_name,
    destinationName: route.destination_location.name,
    destinationCity: route.destination_location.city,
    distance: route.distance_km,
    duration: route.estimated_duration_minutes
  }))
}