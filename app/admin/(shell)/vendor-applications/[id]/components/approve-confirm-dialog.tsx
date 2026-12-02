"use client"

import { Loader2 } from "lucide-react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"

interface ApproveConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  businessName: string
  isApproving: boolean
  onConfirm: () => void
}

/**
 * The second step before approving. Approving is the one review decision the
 * applicant cannot answer: it grants the vendor role at once and emails them,
 * and the review page offers no undo, so it asks first the way Reject does.
 */
export function ApproveConfirmDialog({
  open,
  onOpenChange,
  businessName,
  isApproving,
  onConfirm,
}: ApproveConfirmDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !isApproving && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Approve {businessName}?</AlertDialogTitle>
          <AlertDialogDescription>
            The applicant becomes a vendor straight away: they get access to the vendor dashboard
            and an approval email is sent to them.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isApproving}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={isApproving}
            onClick={(event) => {
              // Keep the dialog open while the approval runs; the page navigates on success.
              event.preventDefault()
              onConfirm()
            }}
          >
            {isApproving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Confirm Approval
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
