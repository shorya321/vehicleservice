'use client'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

interface CompleteBookingDialogProps {
  /** Trip or booking number shown to the vendor; null keeps the dialog closed. */
  tripLabel: string | null
  isCompleting: boolean
  onConfirm: () => void
  onCancel: () => void
}

/**
 * "Are you sure?" before Mark Completed (vendor audit 2026-12-04, #6). Completing releases
 * the driver and vehicle and cannot be undone from the vendor portal, so it is never a
 * single click.
 */
export function CompleteBookingDialog({
  tripLabel,
  isCompleting,
  onConfirm,
  onCancel,
}: CompleteBookingDialogProps) {
  return (
    <AlertDialog
      open={tripLabel !== null}
      onOpenChange={(open) => {
        if (!open && !isCompleting) onCancel()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Mark trip {tripLabel} as completed?</AlertDialogTitle>
          <AlertDialogDescription>
            The driver and vehicle will be released for other bookings. This cannot be undone
            from the vendor portal.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isCompleting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={isCompleting}
            onClick={(event) => {
              // Stay open while saving; the caller closes it when the request settles.
              event.preventDefault()
              onConfirm()
            }}
          >
            {isCompleting ? 'Completing' : 'Mark Completed'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
