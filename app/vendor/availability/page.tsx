import { Metadata } from 'next'
import { requireVendor } from '@/lib/auth/user-actions'
import { getVendorCalendarEvents, getVendorResources } from './actions'
import { bookingMonthWindowUtc } from '@/lib/vendor/date-windows'
import { AvailabilityCalendar } from './components/availability-calendar'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Breadcrumb } from '@/components/ui/breadcrumb'

export const metadata: Metadata = {
  title: 'Availability Calendar - Vendor',
  description: 'Manage vehicle and driver availability',
}

export default async function VendorAvailabilityPage() {
  await requireVendor()

  // Get initial data
  // The current Dubai month, last day included. Built on the server's UTC clock it began at
  // 04:00 on the 1st and ended at the start of the last day (vendor audit #12).
  const month = bookingMonthWindowUtc()

  const [events, resources] = await Promise.all([
    getVendorCalendarEvents(month.start.toISOString(), month.end.toISOString()),
    getVendorResources()
  ])

  return (
    <div className="space-y-6">
      <Breadcrumb homeHref="/vendor/dashboard" homeLabel="Vendor" items={[{ label: 'Availability Calendar' }]} />
        {/* Header */}
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Availability Calendar</h1>
          <p className="text-muted-foreground">
            View and manage vehicle and driver schedules
          </p>
        </div>

        {/* Calendar */}
        <Card>
          <CardHeader>
            <CardTitle>Resource Schedule</CardTitle>
            <CardDescription>
              Click on events to view details. Drag to create unavailability periods.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AvailabilityCalendar
              initialEvents={events}
              vehicles={resources.vehicles}
              drivers={resources.drivers}
            />
          </CardContent>
        </Card>
    </div>
  )
}