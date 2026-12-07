'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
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
import {
  Calendar,
  MapPin,
  User,
  Phone,
  Mail,
  Car,
  Users,
  Luggage,
  CreditCard,
  Clock,
  CheckCircle,
  XCircle,
  AlertCircle,
  Building2,
  UserCheck,
  UserPlus,
  AlertTriangle,
  History,
  ExternalLink,
  Plane
} from 'lucide-react'
import { format } from 'date-fns'
import { toBookingTz } from '@/lib/utils/timezone'
import { formatCurrency } from '@/lib/utils'
import { formatChildAges } from '@/lib/utils/child-ages'
import { updateBookingStatus, updatePaymentStatus } from '../../actions'
import { AssignVendorModal } from '../../components/assign-vendor-modal'
import { toast } from 'sonner'
import { hourlyEndTime, hourlySummary, isHourlyBooking } from '@/lib/trips/display'
import { journeyTabs, viewingJourney } from '@/lib/trips/journey-tabs'
import { TripGroupCard } from './trip-group-card'
import { GuestCustomerInfo } from './guest-customer-info'
import { RefundBusinessBookingDialog } from '../../components/refund-business-booking-dialog'
import { businessStatusChangeBlockedReason } from '@/lib/business/booking-guards'
import { customerPaymentLabel, vendorAssignBlockedReason } from '@/lib/bookings/unpaid-expiry'
import {
  EXPIRED_BOOKING_NOTE,
  customerActionsClosed,
  customerPaymentBlockedReason,
  customerStatusBlockedReason,
  customerTripPaidBlockedReason,
  type AdminPaymentTarget,
  type AdminStatusTarget,
} from '@/lib/bookings/admin-booking-rules'

interface BookingDetailProps {
  booking: any // We'll define proper types later
}

// The current status stays disabled (re-selecting it is a no-op) but must read
// as selected, not faded. Outline buttons are already gold-bordered in the admin
// theme, so only a solid fill reads as selected.
const actionButtonClass = (isCurrent: boolean): string =>
  isCurrent
    ? 'border-primary bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground disabled:opacity-100'
    : ''

export function BookingDetail({ booking }: BookingDetailProps) {
  const isBusinessBooking = booking.bookingType === 'business'
  // Unpaid customer bookings cannot be offered to a vendor; the server enforces it too.
  const assignBlockedReason = vendorAssignBlockedReason(booking.bookingType, booking.payment_status)
  // Customer bookings follow lib/bookings/admin-booking-rules (the server checks the same);
  // business bookings keep their existing guards below.
  const customerState = {
    booking_status: booking.booking_status,
    payment_status: booking.payment_status,
    payment_expired_at: booking.payment_expired_at,
  }
  const statusBlockedReason = (to: AdminStatusTarget): string | null =>
    isBusinessBooking ? null : customerStatusBlockedReason(customerState, to)
  const paymentBlockedReason = (to: AdminPaymentTarget): string | null => {
    if (isBusinessBooking) return null
    const own = customerPaymentBlockedReason(customerState, to)
    // "Paid" on a trip journey covers the whole trip (the server checks the same).
    if (own === null && to === 'completed' && booking.trip_group) {
      return customerTripPaidBlockedReason(booking.trip_group.legs)
    }
    return own
  }
  const customerClosed = !isBusinessBooking && customerActionsClosed(customerState)
  const closedNote = booking.payment_expired_at ? EXPIRED_BOOKING_NOTE : 'This booking was refunded. No further changes apply.'
  // Same rule the server applies: a business cancellation is final, a completed trip stays completed.
  const businessStatusLocked = (to: string) =>
    isBusinessBooking && businessStatusChangeBlockedReason(booking.booking_status, to) !== null
  const [refundOpen, setRefundOpen] = useState(false)
  const router = useRouter()
  const [isUpdating, setIsUpdating] = useState(false)
  const [statusToUpdate, setStatusToUpdate] = useState<'confirmed' | 'completed' | 'cancelled' | null>(null)
  const [showAssignVendorModal, setShowAssignVendorModal] = useState(false)
  const [paymentStatusToUpdate, setPaymentStatusToUpdate] = useState<'completed' | 'failed' | 'refunded' | null>(null)

  // On a round trip or multi-city journey, name the journey a per-journey card acts on.
  const journey = booking.trip_group ? viewingJourney(booking.trip_group, booking.id) : null
  const scopeBadge = journey ? (
    <Badge variant="outline" className="ml-2 align-middle font-normal">{journey} only</Badge>
  ) : null

  const getStatusBadge = (status: string) => {
    const variants: Record<string, any> = {
      confirmed: { variant: 'default' as const, icon: CheckCircle },
      completed: { variant: 'secondary' as const, icon: CheckCircle },
      cancelled: { variant: 'destructive' as const, icon: XCircle },
      pending: { variant: 'outline' as const, icon: Clock },
    }
    
    const config = variants[status] || variants.pending
    const Icon = config.icon
    
    return (
      <Badge variant={config.variant} className="gap-1">
        <Icon className="h-3 w-3" />
        {status.charAt(0).toUpperCase() + status.slice(1)}
      </Badge>
    )
  }

  const getPaymentStatusBadge = (status: string) => {
    const variants: Record<string, any> = {
      completed: { variant: 'default' as const, icon: CheckCircle, color: 'text-green-500' },
      processing: { variant: 'secondary' as const, icon: Clock, color: 'text-blue-500' },
      failed: { variant: 'destructive' as const, icon: XCircle, color: 'text-red-500' },
      refunded: { variant: 'outline' as const, icon: AlertCircle, color: 'text-orange-500' },
      pending: { variant: 'outline' as const, icon: Clock, color: 'text-muted-foreground' },
    }
    
    const config = variants[status] || variants.pending
    const Icon = config.icon
    // Customer bookings read "Awaiting payment" / "Expired (unpaid)"; business keeps its label.
    const label = isBusinessBooking
      ? status.charAt(0).toUpperCase() + status.slice(1)
      : customerPaymentLabel({
          bookingStatus: booking.booking_status,
          paymentStatus: status,
          paymentExpiredAt: booking.payment_expired_at,
        })

    return (
      <Badge variant={config.variant} className="gap-1">
        <Icon className={`h-3 w-3 ${config.color}`} />
        {label}
      </Badge>
    )
  }

  const statusDialogText = (): string => {
    if (!statusToUpdate) return ''
    const label = { confirmed: 'Confirmed', completed: 'Completed', cancelled: 'Cancelled' }[statusToUpdate]
    if (statusToUpdate === 'cancelled' && !isBusinessBooking && booking.payment_status === 'completed') {
      return `The customer paid ${formatCurrency(booking.total_price)}. Cancelling does not refund it; mark the payment Refunded once it has been refunded.`
    }
    if (statusToUpdate === 'cancelled') {
      return 'Cancel this booking? Any vendor assigned to it is released.'
    }
    return `Change this booking's status to ${label}?`
  }

  const paymentDialogText = (): string => {
    if (paymentStatusToUpdate === 'refunded') {
      return 'Marks the payment as refunded. No money is moved by the system.'
    }
    if (paymentStatusToUpdate === 'completed' && !isBusinessBooking) {
      return booking.booking_group_id
        ? 'Use this when the customer paid outside the website (cash or bank transfer). Every journey of this trip is marked paid and confirmed, the same as an online payment.'
        : 'Use this when the customer paid outside the website (cash or bank transfer). The booking is confirmed, the same as an online payment.'
    }
    return paymentStatusToUpdate === 'failed' ? 'Mark the payment as failed?' : 'Mark the payment as paid?'
  }

  const handleStatusUpdate = async () => {
    if (!statusToUpdate) return
    
    setIsUpdating(true)
    try {
      // The booking type must be passed: without it the action defaults to
      // `business_bookings` and a customer booking's status is written to the wrong table.
      const result = await updateBookingStatus(
        booking.id,
        statusToUpdate,
        booking.bookingType || 'customer',
        statusToUpdate === 'cancelled' ? 'Cancelled by admin' : undefined
      )
      if ('error' in result && result.error) {
        toast.error(result.error)
        return
      }
      toast.success(`Booking status updated to ${statusToUpdate}`)
      router.refresh()
    } catch (error) {
      toast.error('Failed to update booking status')
    } finally {
      setIsUpdating(false)
      setStatusToUpdate(null)
    }
  }

  const handlePaymentStatusUpdate = async () => {
    if (!paymentStatusToUpdate) return
    
    setIsUpdating(true)
    try {
      // The booking type must be passed here too: without it the action wrote every
      // payment status to `bookings`, so a business booking updated nothing.
      const result = await updatePaymentStatus(
        booking.id,
        paymentStatusToUpdate,
        booking.bookingType || 'customer'
      )
      if (result.error) {
        toast.error(result.error)
        return
      }
      toast.success(`Payment status updated to ${paymentStatusToUpdate}`)
      router.refresh()
    } catch (error) {
      toast.error('Failed to update payment status')
    } finally {
      setIsUpdating(false)
      setPaymentStatusToUpdate(null)
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      {/* Main Content - Left Side */}
      <div className="lg:col-span-2 space-y-6">
        {booking.trip_group && (
          <TripGroupCard group={booking.trip_group} currentBookingId={booking.id} />
        )}

        {/* Booking Information */}
        <Card>
          <CardHeader>
            <CardTitle>Booking Information</CardTitle>
            <CardDescription>Core booking details and status</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">Booking Number</p>
                <p className="font-mono text-lg font-semibold">{booking.trip_number || booking.booking_number}</p>
                {booking.trip_number && (
                  <p className="font-mono text-xs text-muted-foreground">{booking.booking_number}</p>
                )}
              </div>
              <div className="space-y-1 text-right">
                <p className="text-sm text-muted-foreground">Status</p>
                {getStatusBadge(booking.booking_status)}
              </div>
            </div>

            <Separator />

            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex items-start gap-3">
                <Calendar className="h-4 w-4 text-muted-foreground mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">Pickup Date & Time</p>
                  <p className="font-medium">
                    {format(toBookingTz(booking.pickup_datetime), 'PPP')}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {format(toBookingTz(booking.pickup_datetime), 'p')}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Users className="h-4 w-4 text-muted-foreground mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm text-muted-foreground">Passengers</p>
                  <p className="font-medium">
                    {booking.passenger_count} Passengers
                  </p>
                </div>
              </div>
            </div>

            <Separator />

            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <MapPin className="h-4 w-4 text-green-500 mt-0.5 flex-shrink-0" />
                <div className="space-y-1 flex-1">
                  <p className="text-sm text-muted-foreground">Pickup Location</p>
                  <p className="font-medium">{booking.pickup_address}</p>
                  {booking.from_zone?.name && (
                    <p className="text-sm text-muted-foreground">Zone: {booking.from_zone.name}</p>
                  )}
                  {booking.pickup_map_url && (
                    <a
                      href={booking.pickup_map_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-2 hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open in Google Maps
                    </a>
                  )}
                  {booking.flight_number && (
                    <p className="flex items-center gap-1 text-sm">
                      <Plane className="h-3.5 w-3.5 text-muted-foreground" />
                      Flight <span className="font-medium">{booking.flight_number}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-start gap-3">
                <MapPin className="h-4 w-4 text-red-500 mt-0.5 flex-shrink-0" />
                {isHourlyBooking(booking) ? (
                  <div className="space-y-1 flex-1">
                    <p className="text-sm text-muted-foreground">Hourly hire</p>
                    <p className="font-medium">{hourlySummary(booking)}, as directed</p>
                    {booking.extra_hour_price ? (
                      <p className="text-sm text-muted-foreground">
                        Extra hour {formatCurrency(Number(booking.extra_hour_price))}
                        {hourlyEndTime(booking.pickup_datetime, booking)
                          ? ` · booked until about ${hourlyEndTime(booking.pickup_datetime, booking)}`
                          : ''}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-1 flex-1">
                    <p className="text-sm text-muted-foreground">Dropoff Location</p>
                    <p className="font-medium">{booking.dropoff_address}</p>
                    {booking.to_zone?.name && (
                      <p className="text-sm text-muted-foreground">Zone: {booking.to_zone.name}</p>
                    )}
                    {booking.dropoff_map_url && (
                      <a
                        href={booking.dropoff_map_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-2 hover:underline"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open in Google Maps
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>

            {booking.customer_notes && (
              <>
                <Separator />
                <div>
                  <p className="text-sm text-muted-foreground mb-2">Customer Notes</p>
                  <p className="text-sm">{booking.customer_notes}</p>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* Vehicle Information */}
        <Card>
          <CardHeader>
            <CardTitle>Vehicle Information</CardTitle>
            <CardDescription>Assigned vehicle type details</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-start gap-4">
              <div className="h-12 w-12 rounded-lg bg-muted flex items-center justify-center">
                <Car className="h-6 w-6 text-muted-foreground" />
              </div>
              <div className="flex-1 space-y-2">
                <div>
                  <p className="font-semibold">{booking.vehicle_type?.name || 'N/A'}</p>
                  {booking.vehicle_type?.description && (
                    <p className="text-sm text-muted-foreground mt-1">
                      {booking.vehicle_type.description}
                    </p>
                  )}
                </div>
                <div className="flex gap-4 text-sm">
                  <span className="flex items-center gap-1">
                    <Users className="h-3 w-3" />
                    Up to {booking.vehicle_type?.passenger_capacity || 0} passengers
                  </span>
                  <span className="flex items-center gap-1">
                    <Luggage className="h-3 w-3" />
                    {booking.vehicle_type?.luggage_capacity || 0} luggage
                  </span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Vendor Assignment */}
        <Card>
          <CardHeader>
            <CardTitle>Vendor Assignment{scopeBadge}</CardTitle>
            <CardDescription>Assigned vendor and resources</CardDescription>
          </CardHeader>
          <CardContent>
            {(() => {
              const allAssignments = booking.booking_assignments || []
              const currentAssignment = allAssignments.find((a: any) =>
                ['pending', 'accepted', 'completed'].includes(a.status)
              )
              const cancelledAssignments = allAssignments.filter((a: any) =>
                ['cancelled', 'rejected'].includes(a.status)
              )

              if (!currentAssignment && cancelledAssignments.length === 0) {
                return (
                  <div className="text-center py-6">
                    <Building2 className="h-12 w-12 text-muted-foreground mx-auto mb-3" />
                    <p className="text-sm text-muted-foreground">No vendor assigned yet</p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-3"
                      onClick={() => setShowAssignVendorModal(true)}
                      disabled={assignBlockedReason !== null}
                      title={assignBlockedReason ?? undefined}
                    >
                      Assign Vendor
                    </Button>
                    {assignBlockedReason && (
                      <p className="mt-2 text-xs text-muted-foreground">{assignBlockedReason}</p>
                    )}
                  </div>
                )
              }

              return (
                <div className="space-y-4">
                  {currentAssignment ? (
                    <>
                      <div className={`p-3 rounded-lg border ${
                        currentAssignment.status === 'completed'
                          ? 'bg-blue-50 border-blue-200 dark:bg-blue-900/30 dark:border-blue-800'
                          : currentAssignment.status === 'accepted'
                          ? 'bg-green-50 border-green-200 dark:bg-green-900/30 dark:border-green-800'
                          : 'bg-yellow-50 border-yellow-200 dark:bg-yellow-900/30 dark:border-yellow-800'
                      }`}>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            {currentAssignment.status === 'completed' ? (
                              <CheckCircle className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                            ) : currentAssignment.status === 'accepted' ? (
                              <CheckCircle className="h-5 w-5 text-green-700 dark:text-green-400" />
                            ) : (
                              <Clock className="h-5 w-5 text-yellow-700 dark:text-yellow-400" />
                            )}
                            <span className={`font-semibold ${
                              currentAssignment.status === 'completed'
                                ? 'text-blue-700 dark:text-blue-400'
                                : currentAssignment.status === 'accepted'
                                ? 'text-green-700 dark:text-green-400'
                                : 'text-yellow-700 dark:text-yellow-400'
                            }`}>
                              Assignment {currentAssignment.status.charAt(0).toUpperCase() + currentAssignment.status.slice(1)}
                            </span>
                          </div>
                          {currentAssignment.status === 'completed' && currentAssignment.completed_at && (
                            <span className="text-sm text-blue-600 dark:text-blue-400 font-medium">
                              {currentAssignment.auto_completed_at ? 'Completed automatically, trip ended ' : ''}
                              {format(toBookingTz(currentAssignment.completed_at), 'PPp')}
                            </span>
                          )}
                          {currentAssignment.status === 'accepted' && currentAssignment.accepted_at && (
                            <span className="text-sm text-green-700 dark:text-green-400">
                              {format(toBookingTz(currentAssignment.accepted_at), 'PPp')}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-start gap-4">
                        <div className="h-10 w-10 rounded-lg bg-muted flex items-center justify-center">
                          <Building2 className="h-5 w-5 text-muted-foreground" />
                        </div>
                        <div className="flex-1 space-y-3">
                          <div>
                            <p className="font-semibold">{currentAssignment.vendor?.business_name || 'N/A'}</p>
                          </div>

                          {currentAssignment.driver && (
                            <div className="flex items-center gap-2 text-sm">
                              <UserCheck className="h-4 w-4 text-muted-foreground" />
                              <div>
                                <span className="font-medium">Driver: </span>
                                {currentAssignment.driver.first_name} {currentAssignment.driver.last_name}
                                <span className="text-muted-foreground ml-2">
                                  (License: {currentAssignment.driver.license_number})
                                </span>
                                {currentAssignment.driver.phone && (
                                  <span className="text-muted-foreground ml-2">
                                    • Phone: {currentAssignment.driver.phone}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}

                          {currentAssignment.vehicle && (
                            <div className="flex items-center gap-2 text-sm">
                              <Car className="h-4 w-4 text-muted-foreground" />
                              <div>
                                <span className="font-medium">Vehicle: </span>
                                {currentAssignment.vehicle.make} {currentAssignment.vehicle.model} ({currentAssignment.vehicle.year})
                                <span className="text-muted-foreground ml-2">
                                  Reg: {currentAssignment.vehicle.registration_number}
                                </span>
                              </div>
                            </div>
                          )}

                          {currentAssignment.assigned_at && (
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                              <Clock className="h-4 w-4" />
                              <span>Assigned: {format(toBookingTz(currentAssignment.assigned_at), 'PPp')}</span>
                            </div>
                          )}

                          {currentAssignment.accepted_at && (
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                              <CheckCircle className="h-4 w-4" />
                              <span>Accepted: {format(toBookingTz(currentAssignment.accepted_at), 'PPp')}</span>
                            </div>
                          )}

                          {currentAssignment.completed_at && (
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                              <CheckCircle className="h-4 w-4 text-green-700 dark:text-green-400" />
                              <span className="font-medium text-green-700 dark:text-green-400">
                                {/* An automatic completion stores the trip end, not the moment the job ran. */}
                                {currentAssignment.auto_completed_at ? 'Completed automatically, trip ended' : 'Completed'}: {format(toBookingTz(currentAssignment.completed_at), 'PPp')}
                              </span>
                            </div>
                          )}

                          {currentAssignment.notes && (
                            <div className="mt-3 p-3 bg-muted rounded-lg">
                              <p className="text-sm font-medium mb-1">Notes:</p>
                              <p className="text-sm text-muted-foreground">{currentAssignment.notes}</p>
                            </div>
                          )}
                        </div>
                      </div>

                      {['pending', 'accepted'].includes(currentAssignment.status) && (
                        <div className="flex justify-end pt-3 border-t mt-3">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setShowAssignVendorModal(true)}
                      disabled={assignBlockedReason !== null}
                      title={assignBlockedReason ?? undefined}
                          >
                            {currentAssignment.status === 'accepted' && currentAssignment.driver_id ? (
                              <AlertTriangle className="mr-2 h-4 w-4 text-amber-500" />
                            ) : (
                              <UserPlus className="mr-2 h-4 w-4" />
                            )}
                            Reassign Vendor
                          </Button>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="text-center py-4">
                      <Building2 className="h-10 w-10 text-muted-foreground mx-auto mb-2" />
                      <p className="text-sm text-muted-foreground mb-3">No active vendor assignment</p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setShowAssignVendorModal(true)}
                      disabled={assignBlockedReason !== null}
                      title={assignBlockedReason ?? undefined}
                      >
                        Assign Vendor
                      </Button>
                      {assignBlockedReason && (
                        <p className="mt-2 text-xs text-muted-foreground">{assignBlockedReason}</p>
                      )}
                    </div>
                  )}

                  {cancelledAssignments.length > 0 && (
                    <div className="border-t pt-4 mt-4">
                      <div className="flex items-center gap-2 mb-3">
                        <History className="h-4 w-4 text-muted-foreground" />
                        <p className="text-sm font-medium text-muted-foreground">Previous Assignments</p>
                      </div>
                      <div className="space-y-3">
                        {cancelledAssignments.map((assignment: any) => (
                          <div key={assignment.id} className={`p-3 rounded-lg border ${
                            assignment.status === 'rejected'
                              ? 'bg-red-50/50 border-red-100 dark:bg-red-900/20 dark:border-red-900'
                              : 'bg-muted/50 border-muted'
                          }`}>
                            <div className="flex items-center justify-between mb-1">
                              <div className="flex items-center gap-2">
                                <XCircle className={`h-4 w-4 ${
                                  assignment.status === 'rejected' ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'
                                }`} />
                                <span className="text-sm font-medium">
                                  {assignment.vendor?.business_name || 'Unknown Vendor'}
                                </span>
                                <Badge variant="outline" className="text-xs">
                                  {assignment.status === 'rejected' ? 'Rejected' : 'Cancelled'}
                                </Badge>
                              </div>
                              {assignment.cancelled_at && (
                                <span className="text-xs text-muted-foreground">
                                  {format(toBookingTz(assignment.cancelled_at), 'PPp')}
                                </span>
                              )}
                            </div>
                            {assignment.cancellation_reason && (
                              <p className="text-xs text-muted-foreground ml-6">
                                Reason: {assignment.cancellation_reason}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            })()}
          </CardContent>
        </Card>

        {/* Passengers */}
        {booking.booking_passengers && booking.booking_passengers.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Passenger Information</CardTitle>
              <CardDescription>Details of all passengers</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {booking.booking_passengers.map((passenger: any, index: number) => (
                  <div key={passenger.id} className="flex items-start justify-between p-3 rounded-lg border">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <p className="font-medium">
                          {passenger.first_name} {passenger.last_name}
                        </p>
                        {passenger.is_primary && (
                          <Badge variant="secondary" className="text-xs">Primary</Badge>
                        )}
                      </div>
                      {passenger.email && (
                        <p className="text-sm text-muted-foreground flex items-center gap-1">
                          <Mail className="h-3 w-3" />
                          {passenger.email}
                        </p>
                      )}
                      {passenger.phone && (
                        <p className="text-sm text-muted-foreground flex items-center gap-1">
                          <Phone className="h-3 w-3" />
                          {passenger.phone}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Sidebar - Right Side */}
      <div className="space-y-6">
        {/* Customer Information */}
        <Card>
          <CardHeader>
            <CardTitle>Customer Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {!booking.customer && booking.guest_email ? (
              <GuestCustomerInfo guestEmail={booking.guest_email} passengers={booking.booking_passengers} />
            ) : (<>
            <div className="flex items-center gap-3">
              <Avatar className="h-10 w-10">
                <AvatarImage src={booking.customer?.avatar_url} />
                <AvatarFallback>
                  {booking.customer?.full_name?.slice(0, 2).toUpperCase() || 'UN'}
                </AvatarFallback>
              </Avatar>
              <div className="space-y-1">
                <p className="font-medium">{booking.customer?.full_name || 'N/A'}</p>
                <p className="text-sm text-muted-foreground">
                  {/* No customer (account deleted): `undefined + undefined` rendered as NaN here. */}
                  {booking.customer?.role
                    ? booking.customer.role.charAt(0).toUpperCase() + booking.customer.role.slice(1)
                    : 'No account'}
                </p>
              </div>
            </div>
            
            <Separator />
            
            <div className="space-y-3">
              {booking.customer?.email && (
                <div className="flex items-center gap-2 text-sm">
                  <Mail className="h-4 w-4 text-muted-foreground" />
                  <span>{booking.customer.email}</span>
                </div>
              )}
              {booking.customer?.phone && (
                <div className="flex items-center gap-2 text-sm">
                  <Phone className="h-4 w-4 text-muted-foreground" />
                  <span>{booking.customer.phone}</span>
                </div>
              )}
              <div className="flex items-center gap-2 text-sm">
                <User className="h-4 w-4 text-muted-foreground" />
                <span>Status: {booking.customer?.status || 'N/A'}</span>
              </div>
            </div>
            </>)}
          </CardContent>
        </Card>

        {/* Payment Information */}
        <Card>
          <CardHeader>
            <CardTitle>Payment Information{scopeBadge}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Status</span>
              {getPaymentStatusBadge(booking.payment_status || 'pending')}
            </div>
            
            <Separator />
            
            <div className="space-y-2">
              <div className="flex justify-between">
                <span className="text-sm text-muted-foreground">Base Price</span>
                <span className="font-medium">{formatCurrency(booking.base_price)}</span>
              </div>
              {booking.booking_amenities?.map((amenity: any, index: number) => (
                <div key={index} className="flex justify-between">
                  <span className="text-sm text-muted-foreground">
                    {amenity.addon?.name ||
                     (amenity.amenity_type === 'child_seat_infant' ? 'Infant Seat' :
                      amenity.amenity_type === 'child_seat_booster' ? 'Booster Seat' :
                      amenity.amenity_type === 'extra_luggage' ? 'Extra Luggage' :
                      'Additional Service')}
                    {amenity.quantity > 1 ? ` x${amenity.quantity}` : ''}
                    {formatChildAges(amenity.child_ages)}
                  </span>
                  <span className="font-medium">{formatCurrency(amenity.price)}</span>
                </div>
              ))}
              {booking.booking_amenities?.length > 0 && (
                <div className="flex justify-between">
                  <span className="text-sm text-muted-foreground">Services Total</span>
                  <span className="font-medium">
                    {formatCurrency(booking.booking_amenities.reduce((sum: number, a: any) => sum + a.price, 0))}
                  </span>
                </div>
              )}
              <Separator />
              <div className="flex justify-between">
                <span className="font-semibold">Total Amount</span>
                <span className="font-bold text-lg">{formatCurrency(booking.total_price)}</span>
              </div>
            </div>

            {booking.stripe_payment_intent_id && (
              <>
                <Separator />
                <div className="space-y-2 text-sm">
                  <p className="text-muted-foreground">Payment Intent</p>
                  <p className="font-mono text-xs break-all">{booking.stripe_payment_intent_id}</p>
                </div>
              </>
            )}

            {booking.paid_at && (
              <>
                <Separator />
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Paid At</span>
                  <span>{format(toBookingTz(booking.paid_at), 'PPp')}</span>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* Actions */}
        <Card>
          <CardHeader>
            <CardTitle>Actions{scopeBadge}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {customerClosed ? (
              <p className="text-sm text-muted-foreground">{closedNote}</p>
            ) : (
            <>
            <div className="space-y-2">
              <p className="text-sm font-medium">Update Booking Status</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setStatusToUpdate('confirmed')}
                  className={actionButtonClass(booking.booking_status === 'confirmed')}
                  aria-pressed={booking.booking_status === 'confirmed'}
                  disabled={
                    booking.booking_status === 'confirmed' ||
                    isUpdating ||
                    businessStatusLocked('confirmed') ||
                    statusBlockedReason('confirmed') !== null
                  }
                  title={booking.booking_status === 'confirmed' ? undefined : statusBlockedReason('confirmed') ?? undefined}
                >
                  Confirm
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setStatusToUpdate('completed')}
                  className={actionButtonClass(booking.booking_status === 'completed')}
                  aria-pressed={booking.booking_status === 'completed'}
                  disabled={
                    booking.booking_status === 'completed' ||
                    isUpdating ||
                    businessStatusLocked('completed') ||
                    statusBlockedReason('completed') !== null
                  }
                  title={booking.booking_status === 'completed' ? undefined : statusBlockedReason('completed') ?? undefined}
                >
                  Complete
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setStatusToUpdate('cancelled')}
                  className={actionButtonClass(booking.booking_status === 'cancelled')}
                  aria-pressed={booking.booking_status === 'cancelled'}
                  disabled={
                    booking.booking_status === 'cancelled' ||
                    isUpdating ||
                    businessStatusLocked('cancelled') ||
                    statusBlockedReason('cancelled') !== null
                  }
                  title={booking.booking_status === 'cancelled' ? undefined : statusBlockedReason('cancelled') ?? undefined}
                >
                  Cancel
                </Button>
              </div>
            </div>

            <Separator />

            <div className="space-y-2">
              <p className="text-sm font-medium">Update Payment Status</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPaymentStatusToUpdate('completed')}
                  className={actionButtonClass(booking.payment_status === 'completed')}
                  aria-pressed={booking.payment_status === 'completed'}
                  disabled={
                    booking.payment_status === 'completed' ||
                    isUpdating ||
                    (isBusinessBooking && booking.payment_status === 'refunded') ||
                    paymentBlockedReason('completed') !== null
                  }
                  title={booking.payment_status === 'completed' ? undefined : paymentBlockedReason('completed') ?? undefined}
                >
                  Paid
                </Button>
                {/* Customer card payments report their own failures and the customer can retry,
                    so "Failed" is kept for business bookings only. */}
                {isBusinessBooking && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPaymentStatusToUpdate('failed')}
                  className={actionButtonClass(booking.payment_status === 'failed')}
                  aria-pressed={booking.payment_status === 'failed'}
                  disabled={
                    booking.payment_status === 'failed' ||
                    isUpdating ||
                    (isBusinessBooking && booking.payment_status === 'refunded')
                  }
                >
                  Failed
                </Button>
                )}
                {/* A business booking's refund moves real money back to its wallet, so it goes
                    through the refund dialog and only once the booking is cancelled. Customer
                    bookings keep the status-only action: no money is moved by the system. */}
                {isBusinessBooking ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setRefundOpen(true)}
                    className={actionButtonClass(booking.payment_status === 'refunded')}
                    aria-pressed={booking.payment_status === 'refunded'}
                    disabled={
                      booking.booking_status !== 'cancelled' || booking.payment_status === 'refunded' || isUpdating
                    }
                    title={booking.booking_status !== 'cancelled' ? 'Cancel the booking before refunding it' : undefined}
                  >
                    Refund to wallet
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setPaymentStatusToUpdate('refunded')}
                    className={actionButtonClass(booking.payment_status === 'refunded')}
                    aria-pressed={booking.payment_status === 'refunded'}
                    disabled={booking.payment_status === 'refunded' || isUpdating || paymentBlockedReason('refunded') !== null}
                    title={booking.payment_status === 'refunded' ? undefined : paymentBlockedReason('refunded') ?? undefined}
                  >
                    Refund
                  </Button>
                )}
              </div>
            </div>
            </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Status Update Confirmation Dialog */}
      <AlertDialog open={!!statusToUpdate} onOpenChange={() => setStatusToUpdate(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Update Booking Status</AlertDialogTitle>
            <AlertDialogDescription>
              {statusDialogText()}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleStatusUpdate}>
              Update Status
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Payment Status Update Confirmation Dialog */}
      <AlertDialog open={!!paymentStatusToUpdate} onOpenChange={() => setPaymentStatusToUpdate(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Update Payment Status</AlertDialogTitle>
            <AlertDialogDescription>
              {paymentDialogText()}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handlePaymentStatusUpdate}>
              Update Payment
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Assign Vendor Modal */}
      {showAssignVendorModal && (() => {
        const activeAssignment = booking.booking_assignments?.find(
          (a: any) => ['pending', 'accepted'].includes(a.status)
        )
        const driverAssigned = activeAssignment?.status === 'accepted' && !!activeAssignment?.driver_id
        // Same set as before: the trip's other journeys with no vendor that are not cancelled.
        const otherLegs = booking.trip_group
          ? journeyTabs(booking.trip_group, booking.id).filter((tab) => !tab.current && tab.state === 'unassigned')
          : []
        return (
          <AssignVendorModal
            bookingId={booking.id}
            bookingType={booking.bookingType || 'customer'}
            currentVendorId={activeAssignment?.vendor_id}
            vehicleTypeId={booking.vehicle_type_id}
            otherLegIds={otherLegs.map((tab) => tab.id)}
            otherLegLabels={otherLegs.map((tab) => tab.label)}
            defaultIncludeOtherLegs={!activeAssignment}
            journeyLabel={journey}
            hasDriverAssigned={driverAssigned}
            currentDriverName={
              driverAssigned && activeAssignment?.driver
                ? `${activeAssignment.driver.first_name} ${activeAssignment.driver.last_name}`
                : undefined
            }
            currentVehicleName={
              driverAssigned && activeAssignment?.vehicle
                ? `${activeAssignment.vehicle.make} ${activeAssignment.vehicle.model} (${activeAssignment.vehicle.registration_number})`
                : undefined
            }
            onClose={() => {
              setShowAssignVendorModal(false)
              router.refresh()
            }}
          />
        )
      })()}
      {isBusinessBooking && (
        <RefundBusinessBookingDialog bookingId={booking.id} open={refundOpen} onOpenChange={setRefundOpen} />
      )}
    </div>
  )
}