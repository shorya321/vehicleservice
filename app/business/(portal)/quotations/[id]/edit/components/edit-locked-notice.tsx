/**
 * Shown on the edit page when the quotation can no longer be edited.
 *
 * The page used to redirect to the read-only view instead. Inside the business portal that
 * redirect arrives after the page has started streaming, and the Next.js router throws
 * React error #310 while it navigates (production only; the user still lands on the right
 * page). Rendering this notice needs no navigation at all. The Edit buttons on the detail
 * page are already hidden for these statuses, so people reach this from an old link, a
 * bookmark or the back button.
 *
 * SCOPE: Business module ONLY
 */

import Link from 'next/link';
import { ArrowLeft, Lock } from 'lucide-react';
import { Button } from '@/components/business/ui/button';
import { PortalSectionCard } from '@/app/business/(portal)/components/ui/section-card';

export type LockedQuotationStatus = 'converting' | 'converted';

const COPY: Record<LockedQuotationStatus, { title: string; body: string }> = {
  converted: {
    title: 'This quotation is already booked',
    body: 'Its trips have already been turned into bookings, so it can no longer be edited. Open the quotation to see its bookings.',
  },
  converting: {
    title: 'Bookings are being created',
    body: 'This quotation is being turned into bookings right now, so it cannot be edited. Open the quotation to check its progress.',
  },
};

interface EditLockedNoticeProps {
  quotationId: string;
  status: LockedQuotationStatus;
}

export function EditLockedNotice({ quotationId, status }: EditLockedNoticeProps) {
  const copy = COPY[status];

  return (
    <div data-testid="edit-locked-notice">
      <PortalSectionCard title="Editing is closed" icon={Lock}>
        <div className="space-y-4">
          <div className="space-y-1">
            <p className="font-medium text-foreground">{copy.title}</p>
            <p className="text-sm text-muted-foreground">{copy.body}</p>
          </div>
          <Button asChild variant="outline">
            <Link href={`/business/quotations/${quotationId}`}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              View quotation
            </Link>
          </Button>
        </div>
      </PortalSectionCard>
    </div>
  );
}
