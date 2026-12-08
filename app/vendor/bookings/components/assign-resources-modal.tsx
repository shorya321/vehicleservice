'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { format } from 'date-fns'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { Loader2, User, Car, CheckCircle, XCircle, AlertCircle, Calendar, Plus } from 'lucide-react'
import { acceptAndAssignResources, checkResourceAvailabilityForBooking } from '../actions'
import { QuickAddDriverModal } from './quick-add-driver-modal'
import {
  MAX_TRIP_DURATION_HOURS,
  MIN_TRIP_DURATION_HOURS,
  tripEndFrom,
} from '@/lib/vendor/bookings/duration'
import { toBookingTz } from '@/lib/utils/timezone'
import Link from 'next/link'

interface AssignResourcesModalProps {
  assignmentId: string
  bookingNumber: string
  /** True for Change Assignment on a trip the vendor already accepted. */
  isChange?: boolean
  onClose: () => void
}

/**
 * One thing already holding this resource over the booking's window. `label` arrives
 * ready to show, formatted in the operating timezone by the availability module, so
 * nothing here reformats a timestamp.
 */
interface ResourceConflictView {
  source: string
  label: string
  start: string
  end: string
}

interface ResourceAvailability {
  available: boolean
  conflicts: ResourceConflictView[]
  // Set only when the resource is held back by its standing flag rather than by a
  // window, which is the one case with no conflict to name.
  unavailableReason?: string | null
}

interface Driver {
  id: string
  first_name: string
  last_name: string
  phone: string
  license_number: string
  license_type: string | null
  availability?: ResourceAvailability
}

interface Vehicle {
  id: string
  make: string
  model: string
  year: number
  registration_number: string
  seats: number | null
  transmission: string | null
  fuel_type: string | null
  availability?: ResourceAvailability
}

export function AssignResourcesModal({
  assignmentId,
  bookingNumber,
  isChange = false,
  onClose,
}: AssignResourcesModalProps) {
  const router = useRouter()
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [selectedDriverId, setSelectedDriverId] = useState<string>('')
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('')
  const [isLoading, setIsLoading] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [showQuickAddDriver, setShowQuickAddDriver] = useState(false)
  // How long this booking holds the vehicle and driver. Both are released for other
  // bookings once the window ends, so the vendor sets it to the real length of the job.
  // Null until the first check answers: the server says what to open on, which for an
  // accepted trip is the hold it already has (vendor audit follow-up #2).
  const [durationHours, setDurationHours] = useState<number | null>(null)
  const [durationInput, setDurationInput] = useState<string>('')
  // The hours the lists on screen were checked for, so adopting the server's answer does
  // not trigger a second identical check.
  const lastCheckedHoursRef = useRef<number | null>(null)
  // Only the newest check may update the dialog; a slow earlier answer is dropped.
  const requestSeqRef = useRef(0)
  // Change Assignment pre-selects the trip's current driver and vehicle once, on open.
  const preselectedRef = useRef(false)
  const [assignmentStatus, setAssignmentStatus] = useState<string | null>(null)
  const [currentUnavailable, setCurrentUnavailable] = useState({ driver: false, vehicle: false })
  const [pickupIso, setPickupIso] = useState<string | null>(null)
  // Server-computed, never derived from the browser clock, so the warning cannot flicker
  // or disagree with the availability answer it is explaining.
  const [pickupHasPassed, setPickupHasPassed] = useState(false)
  // Hourly hire: the paid hours, which the hold may not undercut. Null for a transfer.
  const [bookedHours, setBookedHours] = useState<number | null>(null)
  const [minimumHours, setMinimumHours] = useState(MIN_TRIP_DURATION_HOURS)
  const durationTouchedRef = useRef(false)

  const loadResources = useCallback(async (hours?: number) => {
    const seq = ++requestSeqRef.current
    setIsLoading(true)
    try {
      const availabilityData = await checkResourceAvailabilityForBooking(assignmentId, hours)
      if (seq !== requestSeqRef.current) return
      // Refusals arrive as { error }: a thrown message is replaced in production (#11).
      if ('error' in availabilityData) {
        toast.error(availabilityData.error)
        return
      }
      setDrivers(availabilityData.drivers)
      setVehicles(availabilityData.vehicles)
      setPickupIso(availabilityData.bookingTime)
      setPickupHasPassed(availabilityData.pickupHasPassed)
      setBookedHours(availabilityData.bookedHours ?? null)
      setMinimumHours(availabilityData.minimumHoldHours)
      lastCheckedHoursRef.current = availabilityData.durationHours
      // The server picks the opening length (the trip's saved hold, or the hourly minimum);
      // adopt it until the vendor types their own.
      if (!durationTouchedRef.current && availabilityData.durationHours !== hours) {
        setDurationHours(availabilityData.durationHours)
        setDurationInput(String(availabilityData.durationHours))
      }

      // A longer window can turn a chosen driver or vehicle busy. Dropping the selection
      // here stops the vendor submitting one the server would reject anyway.
      setSelectedDriverId((current) =>
        current && !availabilityData.drivers.some((d) => d.id === current && d.availability?.available)
          ? ''
          : current
      )
      setSelectedVehicleId((current) =>
        current && !availabilityData.vehicles.some((v) => v.id === current && v.availability?.available)
          ? ''
          : current
      )

      // First answer only: start Change Assignment on what the trip holds. A driver or
      // vehicle that can no longer take it is left unselected, with a note saying why.
      if (!preselectedRef.current) {
        preselectedRef.current = true
        setAssignmentStatus(availabilityData.assignmentStatus)
        const current = availabilityData.current
        if (current) {
          const driverOk = availabilityData.drivers.some(
            (d) => d.id === current.driverId && d.availability?.available
          )
          const vehicleOk = availabilityData.vehicles.some(
            (v) => v.id === current.vehicleId && v.availability?.available
          )
          setSelectedDriverId(driverOk ? current.driverId : '')
          setSelectedVehicleId(vehicleOk ? current.vehicleId : '')
          setCurrentUnavailable({ driver: !driverOk, vehicle: !vehicleOk })
        }
      }
    } catch (error) {
      // Only a network failure or an unexpected crash lands here; its message is not for
      // the vendor (production replaces it), so show a plain one.
      if (seq !== requestSeqRef.current) return
      console.error(error)
      toast.error('Could not load your drivers and vehicles. Please try again.')
    } finally {
      if (seq === requestSeqRef.current) setIsLoading(false)
    }
  }, [assignmentId])

  // Opening asks with no hours, so the server answers with the right starting length. Later
  // edits are debounced so typing "12" does not fire a check for "1" as well. Running the
  // open twice (React dev mode) is harmless: only the newest answer is used.
  useEffect(() => {
    if (durationHours === null) {
      void loadResources()
      return
    }
    if (durationHours === lastCheckedHoursRef.current) return

    const timer = setTimeout(() => loadResources(durationHours), 400)
    return () => clearTimeout(timer)
  }, [loadResources, durationHours])

  const handleDurationChange = (raw: string) => {
    setDurationInput(raw)
    durationTouchedRef.current = true

    const parsed = Number.parseInt(raw, 10)
    if (Number.isNaN(parsed)) return
    if (parsed < minimumHours || parsed > MAX_TRIP_DURATION_HOURS) return

    setDurationHours(parsed)
  }

  // Snap the box back to the value actually in use if the vendor left it empty or invalid.
  const handleDurationBlur = () => setDurationInput(durationHours === null ? '' : String(durationHours))

  const releaseAtLabel = pickupIso && durationHours !== null
    ? format(toBookingTz(tripEndFrom(new Date(pickupIso), durationHours).toISOString()), 'd MMM yyyy, HH:mm')
    : null

  const pickupLabel = pickupIso
    ? format(toBookingTz(pickupIso), 'd MMM yyyy, HH:mm')
    : null

  const handleDriverCreated = async (driver: { id: string; first_name: string; last_name: string }) => {
    await loadResources(durationHours ?? undefined)
    setSelectedDriverId(driver.id)
  }

  const handleAssign = async () => {
    if (!selectedDriverId || !selectedVehicleId) {
      toast.error('Please select both driver and vehicle')
      return
    }
    if (durationHours === null) return

    setIsSaving(true)
    try {
      const result = await acceptAndAssignResources(
        assignmentId,
        selectedDriverId,
        selectedVehicleId,
        durationHours
      )

      // A refusal keeps the dialog open with the vendor's choices so they can change one.
      if ('error' in result) {
        toast.error(result.error)
        return
      }

      if (result.warning) {
        toast.warning(result.warning)
      } else {
        toast.success(`${changing ? 'Saved' : 'Assigned'}. Released ${releaseAtLabel ? `on ${releaseAtLabel}` : 'after the booking window'}.`)
      }

      router.refresh()
      onClose()
    } catch (error) {
      // Refusals (a busy driver or vehicle) come back as result.error above. This is a
      // network failure or crash, whose message is not for the vendor.
      console.error(error)
      toast.error('Could not assign this booking. Please try again.')
    } finally {
      setIsSaving(false)
    }
  }

  const changing = isChange || assignmentStatus === 'accepted'

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{changing ? 'Change Driver & Vehicle' : 'Assign Driver & Vehicle'}</DialogTitle>
          <DialogDescription>
            {changing
              ? `Change the driver, vehicle or duration for booking #${bookingNumber}`
              : `Assign a driver and vehicle for booking #${bookingNumber}`}
          </DialogDescription>
          <div className="mt-2 flex items-center gap-2">
            <Calendar className="h-4 w-4 text-muted-foreground" />
            <Link
              href="/vendor/availability"
              target="_blank"
              className="text-sm text-primary hover:underline"
            >
              View full availability calendar →
            </Link>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {pickupHasPassed && (
            <div className="flex items-start gap-2 rounded-lg border border-muted bg-muted/50 p-3">
              <AlertCircle className="h-4 w-4 mt-0.5 text-muted-foreground shrink-0" />
              <p className="text-sm text-muted-foreground">
                This pickup was due{pickupLabel ? ` on ${pickupLabel}` : ''} and has already
                passed. Availability below is still measured against that original window, so
                a driver or vehicle can read as unavailable for a block or trip that is over
                in real time.
              </p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="duration">Booking duration (hours)</Label>
            <Input
              id="duration"
              type="number"
              inputMode="numeric"
              min={minimumHours}
              max={MAX_TRIP_DURATION_HOURS}
              step={1}
              value={durationInput}
              onChange={(e) => handleDurationChange(e.target.value)}
              onBlur={handleDurationBlur}
              disabled={isSaving || durationHours === null}
            />
            <p className="text-xs text-muted-foreground">
              {bookedHours ? `Hourly hire of ${bookedHours} hours, so the minimum hold is ${minimumHours} hours. ` : ''}
              {releaseAtLabel
                ? `Vehicle and driver stay booked until ${releaseAtLabel}, then free up for other bookings.`
                : `Vehicle and driver stay booked for this long from pickup (${minimumHours}-${MAX_TRIP_DURATION_HOURS} hours).`}
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="driver">Select Driver</Label>
              <button
                type="button"
                onClick={() => setShowQuickAddDriver(true)}
                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
              >
                <Plus className="h-3 w-3" />
                Add Driver
              </button>
            </div>
            {isLoading ? (
              <div className="flex items-center justify-center h-10 border rounded-md">
                <Loader2 className="h-4 w-4 animate-spin" />
              </div>
            ) : (
              <Select
                value={selectedDriverId}
                onValueChange={setSelectedDriverId}
              >
                <SelectTrigger id="driver">
                  <SelectValue placeholder="Choose a driver..." />
                </SelectTrigger>
                <SelectContent>
                  {drivers.length === 0 ? (
                    <div className="p-2 text-sm text-muted-foreground text-center">
                      No drivers available
                    </div>
                  ) : (
                    drivers.map((driver) => (
                      <SelectItem
                        key={driver.id}
                        value={driver.id}
                        disabled={!driver.availability?.available}
                      >
                        <div className="flex items-center gap-2">
                          <User className="h-4 w-4 text-muted-foreground" />
                          <div className="flex flex-col flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-medium">
                                {driver.first_name} {driver.last_name}
                              </span>
                              {driver.availability?.available ? (
                                <Badge variant="outline" className="text-xs">
                                  <CheckCircle className="h-3 w-3 mr-1 text-green-700 dark:text-green-400" />
                                  Available
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-xs">
                                  <XCircle className="h-3 w-3 mr-1 text-red-600 dark:text-red-400" />
                                  Unavailable
                                </Badge>
                              )}
                            </div>
                            {!driver.availability?.available && (
                              <span className="text-xs text-red-600 dark:text-red-400">
                                {driver.availability?.unavailableReason ??
                                  driver.availability?.conflicts
                                    .map((conflict) => conflict.label)
                                    .join('; ')}
                              </span>
                            )}
                            <span className="text-xs text-muted-foreground">
                              License: {driver.license_number}
                              {driver.license_type && ` (${driver.license_type})`}
                            </span>
                          </div>
                        </div>
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            )}
            {currentUnavailable.driver && !selectedDriverId && !isLoading && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                The driver on this trip can no longer take it. Choose another driver.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="vehicle">Select Vehicle</Label>
            {isLoading ? (
              <div className="flex items-center justify-center h-10 border rounded-md">
                <Loader2 className="h-4 w-4 animate-spin" />
              </div>
            ) : (
              <Select
                value={selectedVehicleId}
                onValueChange={setSelectedVehicleId}
              >
                <SelectTrigger id="vehicle">
                  <SelectValue placeholder="Choose a vehicle..." />
                </SelectTrigger>
                <SelectContent>
                  {vehicles.length === 0 ? (
                    <div className="p-2 text-sm text-muted-foreground text-center">
                      No vehicles available
                    </div>
                  ) : (
                    vehicles.map((vehicle) => (
                      <SelectItem
                        key={vehicle.id}
                        value={vehicle.id}
                        disabled={!vehicle.availability?.available}
                      >
                        <div className="flex items-center gap-2">
                          <Car className="h-4 w-4 text-muted-foreground" />
                          <div className="flex flex-col flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-medium">
                                {vehicle.make} {vehicle.model} ({vehicle.year})
                              </span>
                              {vehicle.availability?.available ? (
                                <Badge variant="outline" className="text-xs">
                                  <CheckCircle className="h-3 w-3 mr-1 text-green-700 dark:text-green-400" />
                                  Available
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-xs">
                                  <XCircle className="h-3 w-3 mr-1 text-red-600 dark:text-red-400" />
                                  Unavailable
                                </Badge>
                              )}
                            </div>
                            {!vehicle.availability?.available && (
                              <span className="text-xs text-red-600 dark:text-red-400">
                                {vehicle.availability?.unavailableReason ??
                                  vehicle.availability?.conflicts
                                    .map((conflict) => conflict.label)
                                    .join('; ')}
                              </span>
                            )}
                            <span className="text-xs text-muted-foreground">
                              {vehicle.registration_number}
                              {vehicle.seats && ` • ${vehicle.seats} seats`}
                              {vehicle.transmission && ` • ${vehicle.transmission}`}
                            </span>
                          </div>
                        </div>
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            )}
            {currentUnavailable.vehicle && !selectedVehicleId && !isLoading && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                The vehicle on this trip can no longer take it. Choose another vehicle.
              </p>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={handleAssign} 
            disabled={isSaving || durationHours === null || !selectedDriverId || !selectedVehicleId}
          >
            {isSaving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {changing ? 'Saving' : 'Assigning...'}
              </>
            ) : changing ? (
              'Save Changes'
            ) : (
              'Accept & Assign'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>

      <QuickAddDriverModal
        open={showQuickAddDriver}
        onClose={() => setShowQuickAddDriver(false)}
        onDriverCreated={handleDriverCreated}
      />
    </Dialog>
  )
}