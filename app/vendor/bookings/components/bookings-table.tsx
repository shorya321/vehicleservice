'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { StatusPill, statusLabel, type StatusTone } from '@/components/admin/ui/status-pill'
import { RowViewLink } from '@/components/admin/ui/row-view-link'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { 
  MoreHorizontal, 
  Eye,
  CheckCircle,
  XCircle,
  Calendar,
  MapPin,
  Car,
  User,
  Phone,
  UserCheck,
  Clock,
  Plane
} from 'lucide-react'
import { formatCurrency } from '@/lib/utils'
import { format } from 'date-fns'
import { toBookingTz } from '@/lib/utils/timezone'
import { toast } from 'sonner'
import { VendorBooking, completeBooking } from '../actions'
import { AssignResourcesModal } from './assign-resources-modal'
import { RejectAssignmentModal } from './reject-assignment-modal'
import { ChangeDurationModal } from './change-duration-modal'
import { CompleteBookingDialog } from './complete-booking-dialog'
import { completedLabel } from '@/lib/vendor/bookings/completion'
import { tripEndFrom } from '@/lib/vendor/bookings/duration'
import { useVendorData } from '@/lib/vendor/vendor-data-context'

interface BookingsTableProps {
  bookings: VendorBooking[]
}

export function BookingsTable({ bookings }: BookingsTableProps) {
  const router = useRouter()
  const { suspension } = useVendorData()
  const [assignModalData, setAssignModalData] = useState<{
    assignmentId: string
    bookingNumber: string
    isChange?: boolean
  } | null>(null)
  const [rejectModalData, setRejectModalData] = useState<{
    assignmentId: string
    bookingNumber: string
  } | null>(null)
  const [durationModalData, setDurationModalData] = useState<{
    assignmentId: string
    bookingNumber: string
    pickupDatetime: string
    currentHours: number | null
    bookedHours: number | null
  } | null>(null)
  const [isCompleting, setIsCompleting] = useState(false)
  // Mark Completed asks first; this holds the trip awaiting confirmation.
  const [completeTarget, setCompleteTarget] = useState<{
    assignmentId: string
    bookingNumber: string
  } | null>(null)

  const handleCompleteBooking = async (assignmentId: string, bookingNumber: string) => {
    try {
      setIsCompleting(true)
      const result = await completeBooking(assignmentId)
      // Refusals (pickup not reached, cancelled) arrive as { error }: a thrown message is
      // replaced in production (#11).
      if ('error' in result) {
        toast.error(result.error)
        return
      }
      toast.success(`Booking ${bookingNumber} marked as completed.`)
      router.refresh()
    } catch (error) {
      console.error('Error completing booking:', error)
      toast.error('Could not complete this booking. Please try again.')
    } finally {
      setIsCompleting(false)
      setCompleteTarget(null)
    }
  }

  const getStatusBadge = (status: string, autoCompletedAt?: string | null) => {
    const tones: Record<string, StatusTone> = {
      accepted: 'success',
      completed: 'success-strong',
      rejected: 'danger',
      cancelled: 'danger',
      pending: 'pending',
    }

    const icons: Record<string, React.ReactNode> = {
      accepted: <CheckCircle />,
      completed: <CheckCircle />,
      rejected: <XCircle />,
      cancelled: <XCircle />,
      pending: <Calendar />,
    }

    return (
      <StatusPill tone={tones[status] ?? 'neutral'}>
        {icons[status]}
        {status === 'completed' ? completedLabel(autoCompletedAt) : statusLabel(status)}
      </StatusPill>
    )
  }

  return (
    <>
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[120px]">Trip #</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>Pickup Date/Time</TableHead>
              <TableHead>Route</TableHead>
              <TableHead>Vehicle</TableHead>
              <TableHead>Assignment</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {bookings.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center text-muted-foreground">
                  No bookings assigned yet
                </TableCell>
              </TableRow>
            ) : (
              bookings.map((assignment) => (
                <TableRow key={assignment.id}>
                  <TableCell className="font-mono text-xs">
                    <Link
                      href={`/vendor/bookings/${assignment.id}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {assignment.booking?.trip_number || assignment.booking?.booking_number || 'N/A'}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <div className="max-w-[140px] text-sm [&>div]:truncate">
                      {assignment.booking?.booking_passengers && assignment.booking.booking_passengers.length > 0 ? (
                        (() => {
                          const primaryPassenger = assignment.booking.booking_passengers.find(p => p.is_primary) || assignment.booking.booking_passengers[0]
                          return (
                            <>
                              <div className="font-medium">
                                {primaryPassenger.first_name} {primaryPassenger.last_name}
                              </div>
                              <div className="text-muted-foreground">
                                {primaryPassenger.email || 'No email'}
                              </div>
                              {primaryPassenger.phone && (
                                <div className="flex items-center gap-1 text-muted-foreground">
                                  <Phone className="h-3 w-3" />
                                  {primaryPassenger.phone}
                                </div>
                              )}
                            </>
                          )
                        })()
                      ) : assignment.booking?.customer_name ? (
                        <>
                          <div className="font-medium">
                            {assignment.booking.customer_name}
                          </div>
                          <div className="text-muted-foreground">
                            {assignment.booking.customer_email || 'No email'}
                          </div>
                          {assignment.booking.customer_phone && (
                            <div className="flex items-center gap-1 text-muted-foreground">
                              <Phone className="h-3 w-3" />
                              {assignment.booking.customer_phone}
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="text-muted-foreground">No customer info</div>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2 whitespace-nowrap text-sm">
                      <div>
                        <div className="font-medium">
                          {assignment.booking?.pickup_datetime ? format(toBookingTz(assignment.booking.pickup_datetime), 'MMM dd, yyyy') : 'N/A'}
                        </div>
                        <div className="text-muted-foreground">
                          {assignment.booking?.pickup_datetime ? format(toBookingTz(assignment.booking.pickup_datetime), 'HH:mm') : 'N/A'}
                        </div>
                        {/* Still awaiting the vendor with its departure already behind us.
                            The assign dialog judges availability against that historic
                            window, so resources can read as unavailable over a block or
                            trip that is long finished. Unmarked, that looks like a bug. */}
                        {assignment.pickup_has_passed && (
                          <Badge
                            variant="outline"
                            className="mt-1 text-xs text-muted-foreground whitespace-nowrap"
                          >
                            <Clock className="h-3 w-3 mr-1" />
                            Past pickup
                          </Badge>
                        )}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="space-y-1 text-sm max-w-[140px]">
                      <div className="flex items-start gap-1">
                        <MapPin className="h-3 w-3 text-muted-foreground mt-0.5 flex-shrink-0" />
                        {assignment.booking?.pickup_map_url ? (
                          <a
                            href={assignment.booking.pickup_map_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="truncate underline decoration-dotted underline-offset-2 hover:text-primary"
                            title={`${assignment.booking.pickup_address || ''} (open in Google Maps)`}
                          >
                            {assignment.booking.pickup_address || 'N/A'}
                          </a>
                        ) : (
                          <span className="truncate" title={assignment.booking?.pickup_address ?? undefined}>{assignment.booking?.pickup_address || 'N/A'}</span>
                        )}
                      </div>
                      <div className="flex items-start gap-1">
                        <MapPin className="h-3 w-3 text-muted-foreground mt-0.5 flex-shrink-0" />
                        {assignment.booking?.dropoff_map_url ? (
                          <a
                            href={assignment.booking.dropoff_map_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="truncate underline decoration-dotted underline-offset-2 hover:text-primary"
                            title={`${assignment.booking.dropoff_address || ''} (open in Google Maps)`}
                          >
                            {assignment.booking.dropoff_address || 'N/A'}
                          </a>
                        ) : (
                          <span className="truncate" title={assignment.booking?.dropoff_address ?? undefined}>{assignment.booking?.dropoff_address || 'N/A'}</span>
                        )}
                      </div>
                      {assignment.booking?.flight_number && (
                        <div className="flex items-center gap-1 text-muted-foreground">
                          <Plane className="h-3 w-3 flex-shrink-0" />
                          <span className="truncate">Flight {assignment.booking.flight_number}</span>
                        </div>
                      )}
                      {assignment.booking?.trip_label && (
                        <StatusPill tone="neutral" className="h-auto whitespace-normal py-0.5">
                          {assignment.booking.trip_label}
                        </StatusPill>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm">
                        <span className="font-medium">
                          {assignment.booking?.vehicle_type?.name || 'N/A'}
                        </span>
                      </div>
                      {assignment.booking?.vehicle_type?.category && (
                        <Badge variant="secondary" className="text-xs">
                          {assignment.booking.vehicle_type.category.name}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    {assignment.driver && assignment.vehicle ? (
                      <div className="space-y-1 text-sm">
                        <div className="flex items-center gap-1">
                          <User className="h-3 w-3 text-muted-foreground" />
                          <span className="font-medium">
                            {assignment.driver.first_name} {assignment.driver.last_name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <Car className="h-3 w-3 text-muted-foreground" />
                          <span className="text-muted-foreground">
                            {assignment.vehicle.make} {assignment.vehicle.model}
                          </span>
                        </div>
                        {assignment.status === 'accepted' && assignment.booking?.pickup_datetime && (
                          <div className="flex items-center gap-1">
                            <Clock className="h-3 w-3 text-muted-foreground" />
                            <span className="text-xs text-muted-foreground">
                              Free {format(
                                toBookingTz(
                                  tripEndFrom(
                                    new Date(assignment.booking.pickup_datetime),
                                    assignment.estimated_duration_hours
                                  ).toISOString()
                                ),
                                'MMM dd, HH:mm'
                              )}
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <StatusPill tone="warning">Not assigned</StatusPill>
                    )}
                  </TableCell>
                  <TableCell>
                    {getStatusBadge(assignment.status, assignment.auto_completed_at)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-semibold">
                    {assignment.booking?.total_price ? formatCurrency(assignment.booking.total_price) : 'N/A'}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-0.5">
                    <RowViewLink href={`/vendor/bookings/${assignment.id}`} />
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" className="h-8 w-8 p-0">
                          <span className="sr-only">Open menu</span>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuLabel>Actions</DropdownMenuLabel>
                        <DropdownMenuSeparator />

                        <DropdownMenuItem asChild>
                          <Link href={`/vendor/bookings/${assignment.id}`}>
                            <Eye className="mr-2 h-4 w-4" />
                            View Details
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        
                        {assignment.status === 'pending' && (
                          <>
                            {/* After pickup the offer can only be rejected: the server refuses
                                acceptance (vendor audit #8), so the menu does not offer it. */}
                            {!suspension && !assignment.pickup_time_reached && (
                            <DropdownMenuItem
                              onClick={() => setAssignModalData({
                                assignmentId: assignment.id,
                                bookingNumber: assignment.booking?.trip_number || assignment.booking?.booking_number || 'N/A'
                              })}
                            >
                              <UserCheck className="mr-2 h-4 w-4" />
                              Accept & Assign
                            </DropdownMenuItem>
                            )}
                            {!suspension && assignment.pickup_time_reached && (
                              <DropdownMenuItem disabled>
                                <UserCheck className="mr-2 h-4 w-4" />
                                Accept (pickup time passed)
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              className="text-destructive"
                              onClick={() => setRejectModalData({
                                assignmentId: assignment.id,
                                bookingNumber: assignment.booking?.trip_number || assignment.booking?.booking_number || 'N/A'
                              })}
                            >
                              <XCircle className="mr-2 h-4 w-4" />
                              Reject Assignment
                            </DropdownMenuItem>
                          </>
                        )}
                        
                        {assignment.status === 'accepted' && !assignment.driver && (
                          <DropdownMenuItem
                            onClick={() => setAssignModalData({
                              assignmentId: assignment.id,
                              bookingNumber: assignment.booking.trip_number || assignment.booking.booking_number
                            })}
                          >
                            <UserCheck className="mr-2 h-4 w-4" />
                            Assign Resources
                          </DropdownMenuItem>
                        )}
                        
                        {assignment.status === 'accepted' && assignment.driver && (
                          <>
                            <DropdownMenuItem
                              onClick={() => setAssignModalData({
                                assignmentId: assignment.id,
                                bookingNumber: assignment.booking.trip_number || assignment.booking.booking_number,
                                isChange: true,
                              })}
                            >
                              <UserCheck className="mr-2 h-4 w-4" />
                              Change Assignment
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => setDurationModalData({
                                assignmentId: assignment.id,
                                bookingNumber: assignment.booking.trip_number || assignment.booking.booking_number,
                                pickupDatetime: assignment.booking.pickup_datetime,
                                currentHours: assignment.estimated_duration_hours,
                                bookedHours: assignment.booking.booked_hours ?? null,
                              })}
                            >
                              <Clock className="mr-2 h-4 w-4" />
                              Change Duration
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => setCompleteTarget({
                                assignmentId: assignment.id,
                                bookingNumber: assignment.booking?.trip_number || assignment.booking?.booking_number || 'N/A',
                              })}
                              // A trip cannot be completed before its pickup time; the server refuses it too.
                              disabled={isCompleting || !assignment.pickup_time_reached}
                              className="text-green-700 dark:text-green-400"
                            >
                              <CheckCircle className="mr-2 h-4 w-4" />
                              {assignment.pickup_time_reached ? 'Mark Completed' : 'Mark Completed (after pickup)'}
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {assignModalData && (
        <AssignResourcesModal
          assignmentId={assignModalData.assignmentId}
          bookingNumber={assignModalData.bookingNumber}
          isChange={assignModalData.isChange}
          onClose={() => setAssignModalData(null)}
        />
      )}

      {rejectModalData && (
        <RejectAssignmentModal
          assignmentId={rejectModalData.assignmentId}
          bookingNumber={rejectModalData.bookingNumber}
          onClose={() => setRejectModalData(null)}
        />
      )}

      {durationModalData && (
        <ChangeDurationModal
          assignmentId={durationModalData.assignmentId}
          bookingNumber={durationModalData.bookingNumber}
          pickupDatetime={durationModalData.pickupDatetime}
          currentHours={durationModalData.currentHours}
          bookedHours={durationModalData.bookedHours}
          onClose={() => setDurationModalData(null)}
        />
      )}

      <CompleteBookingDialog
        tripLabel={completeTarget?.bookingNumber ?? null}
        isCompleting={isCompleting}
        onConfirm={() => {
          if (completeTarget) handleCompleteBooking(completeTarget.assignmentId, completeTarget.bookingNumber)
        }}
        onCancel={() => setCompleteTarget(null)}
      />
    </>
  )
}