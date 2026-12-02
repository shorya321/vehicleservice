"use client"

import Link from "next/link"
import { format } from "date-fns"
import { Ban } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { useVendorData } from "@/lib/vendor/vendor-data-context"
import { toBookingTz } from "@/lib/utils/timezone"

/**
 * Shown on every vendor page while the vendor is suspended. Says what is paused,
 * what still works, and where to fix documents (the business profile).
 */
export function VendorSuspensionBanner() {
  const { suspension } = useVendorData()
  if (!suspension) return null

  return (
    <Alert variant="destructive" className="mb-6">
      <Ban className="h-4 w-4" />
      <AlertTitle>Your vendor account is suspended</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>
          Since {format(toBookingTz(suspension.suspended_at), "PPP")}. You cannot accept or receive new
          bookings, or create new offline bookings, until an admin reinstates your account.
        </p>
        <p className="whitespace-pre-wrap">
          <span className="font-medium">Reason: </span>
          {suspension.reason}
        </p>
        <p>
          You can still manage existing bookings, vehicles and drivers. If the reason concerns your
          documents, update them on your{" "}
          <Link href="/vendor/profile" className="font-medium underline underline-offset-4">
            business profile
          </Link>{" "}
          and contact support.
        </p>
      </AlertDescription>
    </Alert>
  )
}
