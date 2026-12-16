'use client';

/**
 * Edit DateTime Modal Component
 * Modal for modifying booking pickup datetime
 */

import { bookingTodayAsCalendarDate } from '@/lib/business/utils/timezone'
import { useEffect, useRef, useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { format, parse } from 'date-fns';
import { toBookingTz, bookingUtcToLocalInput, bookingLocalInputToUtc } from '@/lib/business/utils/timezone';
import { Clock, CalendarDays, Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/business/ui/button';
import { FormDatePicker } from '@/components/ui/form-date-picker';
import { FormTimePicker } from '@/components/ui/form-time-picker';
import { Textarea } from '@/components/ui/textarea';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Alert, AlertDescription } from '@/app/business/(portal)/components/ui/alert';
import { toast } from 'sonner';
import { adjustToFloor } from '@/lib/business/trips/pickup-floor';
import { usePickupFloor } from '../new/components/trips/use-pickup-floor';
import { getRescheduleLeadMinutes } from './reschedule-lead-action';
import {
  getHoursRemainingToModify,
  MODIFICATION_CUTOFF_HOURS,
} from '@/lib/business/booking-utils';

interface EditDateTimeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookingId: string;
  bookingNumber: string;
  currentDatetime: string;
  onSuccess?: () => void;
}

const formSchema = z.object({
  pickup_datetime: z.string().min(1, 'Pickup date and time is required'),
  reason: z.string().max(500, 'Reason must be 500 characters or less').optional(),
});

type FormData = z.infer<typeof formSchema>;

export function EditDateTimeModal({
  open,
  onOpenChange,
  bookingId,
  bookingNumber,
  currentDatetime,
  onSuccess,
}: EditDateTimeModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Saved, and waiting for the page behind to reload with the new time.
  const [isRefreshing, startRefresh] = useTransition();
  const isBusy = isSubmitting || isRefreshing;
  // The reschedule cutoff until the booking's own lead time arrives; the server checks both.
  const [leadMinutes, setLeadMinutes] = useState(MODIFICATION_CUTOFF_HOURS * 60);
  const floor = usePickupFloor(leadMinutes);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getRescheduleLeadMinutes(bookingId).then((minutes) => {
      if (!cancelled && minutes !== null) setLeadMinutes(minutes);
    });
    return () => {
      cancelled = true;
    };
  }, [open, bookingId]);
  const leadHours = Math.ceil(leadMinutes / 60);

  const hoursRemaining = getHoursRemainingToModify(currentDatetime);

  // Format current datetime for display
  const currentDatetimeFormatted = format(
    toBookingTz(currentDatetime),
    'EEEE, MMMM d, yyyy h:mm a'
  );

  // Convert current datetime to local input format
  const currentDatetimeLocal = bookingUtcToLocalInput(currentDatetime);

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      pickup_datetime: currentDatetimeLocal,
      reason: '',
    },
  });

  // The form outlives the window, so start each opening from the booking itself. Only on opening:
  // a page refresh behind the open window must not wipe what is being typed.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) {
      form.reset({ pickup_datetime: currentDatetimeLocal, reason: '' });
    }
    wasOpen.current = open;
  }, [open, currentDatetimeLocal, form]);

  async function onSubmit(values: FormData) {
    setIsSubmitting(true);

    try {
      // The datetime-local value is Dubai wall-clock, not browser-local.
      const newDatetimeISO = bookingLocalInputToUtc(values.pickup_datetime).toISOString();

      const response = await fetch(`/api/business/bookings/${bookingId}/datetime`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          pickup_datetime: newDatetimeISO,
          reason: values.reason || undefined,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to update booking');
      }

      toast.success('Booking Updated', {
        description: 'The pickup date and time has been updated successfully.',
      });

      // One transition, so the window closes when the new time is on the page. Closing sooner
      // would let it be reopened, and resubmitted, with the old time.
      startRefresh(() => {
        onSuccess?.();
        onOpenChange(false);
      });
    } catch (error) {
      console.error('Failed to update booking datetime:', error);
      toast.error('Error', {
        description: error instanceof Error ? error.message : 'Failed to update booking',
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!isRefreshing) onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-primary" />
            Edit Pickup Date & Time
          </DialogTitle>
          <DialogDescription>
            Modify the pickup date and time for booking {bookingNumber}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            {/* Time Remaining Warning */}
            <Alert className="border-amber-500/50 bg-amber-500/10">
              <Clock className="h-4 w-4 text-amber-600" />
              <AlertDescription className="text-amber-700 dark:text-amber-400">
                <strong>{hoursRemaining} hour{hoursRemaining === 1 ? '' : 's'}</strong> remaining to
                modify this booking. Changes must be made at least {MODIFICATION_CUTOFF_HOURS} hours
                before pickup.
              </AlertDescription>
            </Alert>

            {/* Current DateTime Display */}
            <div className="rounded-lg border border-border bg-muted/30 p-4">
              <div className="text-sm text-muted-foreground mb-1">Current Pickup Time</div>
              <div className="font-medium text-foreground">{currentDatetimeFormatted}</div>
            </div>

            {/* New DateTime Input */}
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="pickup_datetime"
                render={({ field }) => {
                  const dateValue = field.value ? field.value.split('T')[0] : '';
                  const timeValue = field.value ? field.value.split('T')[1] || '' : '';
                  return (
                    <FormItem>
                      <FormLabel>New Pickup Date</FormLabel>
                      <FormControl>
                        <FormDatePicker
                          value={dateValue ? parse(dateValue, 'yyyy-MM-dd', new Date()) : undefined}
                          onChange={(date) => {
                            if (!date) {
                              field.onChange('');
                              return;
                            }
                            // Fills an empty time, and moves a time the new date makes too soon.
                            const next = adjustToFloor(format(date, 'yyyy-MM-dd'), timeValue, floor);
                            field.onChange(`${next.date}T${next.time}`);
                          }}
                          // Compared as 'yyyy-MM-dd' strings: the calendar hands back a browser-local Date.
                          disabled={(date) =>
                            floor
                              ? format(date, 'yyyy-MM-dd') < floor.date
                              : date < bookingTodayAsCalendarDate()
                          }
                          placeholder="Select date"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  );
                }}
              />
              <FormField
                control={form.control}
                name="pickup_datetime"
                render={({ field }) => {
                  const dateValue = field.value ? field.value.split('T')[0] : '';
                  const timeValue = field.value ? field.value.split('T')[1] || '' : '';
                  return (
                    <FormItem>
                      <FormLabel>New Pickup Time</FormLabel>
                      <FormControl>
                        <FormTimePicker
                          value={timeValue}
                          onChange={(time) => {
                            if (dateValue) field.onChange(`${dateValue}T${time}`);
                          }}
                          minTime={floor && dateValue === floor.date ? floor.time : undefined}
                          isDisabled={!dateValue}
                          popoverClassName=""
                          placeholder="Select time"
                        />
                      </FormControl>
                      <FormDescription>
                        Must be at least {leadHours}h from now
                      </FormDescription>
                    </FormItem>
                  );
                }}
              />
            </div>

            {/* Reason (Optional) */}
            <FormField
              control={form.control}
              name="reason"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Reason for Change (Optional)</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Customer requested a different time..."
                      rows={3}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isBusy}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isBusy}>
                {isBusy ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Updating...
                  </>
                ) : (
                  'Update Pickup Time'
                )}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
