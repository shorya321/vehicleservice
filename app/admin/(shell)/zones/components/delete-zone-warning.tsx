import React from 'react'

interface DeleteZoneWarningProps {
  locationCount: number | undefined
}

/** The red line in the single-delete dialog for a zone that still has locations. */
export function DeleteZoneWarning({ locationCount }: DeleteZoneWarningProps) {
  return (
    <>
      {/* Compare, never `count &&`: a 0 count would render as a stray "0". */}
      {(locationCount ?? 0) > 0 && (
        <span className="block mt-2 font-semibold text-destructive">
          This zone has {locationCount} location(s) assigned and cannot be deleted.
        </span>
      )}
    </>
  )
}
