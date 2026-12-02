"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { toast } from "sonner"
import { CheckCircle2, XCircle, Loader2 } from "lucide-react"
import { approveVendorApplication, rejectVendorApplication } from "../actions"
import { ApproveConfirmDialog } from "./approve-confirm-dialog"

interface VendorApplicationActionsProps {
  applicationId: string
  /** The `updated_at` this page rendered. The RPC refuses to act on stale data. */
  expectedUpdatedAt: string
  /** Named in the approve confirmation. */
  businessName: string
}

/** The applicant edited the application after this page was rendered. */
const isStaleReviewError = (message: string) => message.startsWith("This application was edited")

export function VendorApplicationActions({ applicationId, expectedUpdatedAt, businessName }: VendorApplicationActionsProps) {
  const router = useRouter()
  const [isApproving, setIsApproving] = useState(false)
  const [isRejecting, setIsRejecting] = useState(false)
  const [showRejectDialog, setShowRejectDialog] = useState(false)
  const [showApproveDialog, setShowApproveDialog] = useState(false)
  const [rejectionReason, setRejectionReason] = useState("")
  const [adminNotes, setAdminNotes] = useState("")

  const handleApprove = async () => {
    setIsApproving(true)

    try {
      const result = await approveVendorApplication({
        applicationId,
        expectedUpdatedAt,
        adminNotes: adminNotes || undefined,
      })

      if (result.error) {
        toast.error(result.error)
        setShowApproveDialog(false)
        // Pull in the applicant's changes so the admin reviews current details.
        if (isStaleReviewError(result.error)) router.refresh()
        return
      }

      if (result.emailDelivered) {
        toast.success("Application approved. Approval email sent to the vendor.")
      } else {
        // The approval stands; only the notice failed. Said plainly, because the admin
        // is now the only route left to the vendor.
        toast.warning("Application approved, but the notification email could not be sent. Contact the vendor directly.", {
          duration: 10000,
        })
      }
      router.refresh()
      router.push('/admin/vendor-applications')
    } catch (error) {
      console.error('Error approving application:', error)
      toast.error("Failed to approve application")
    } finally {
      setIsApproving(false)
    }
  }

  const handleReject = async () => {
    if (!rejectionReason.trim()) {
      toast.error("Please provide a rejection reason")
      return
    }

    setIsRejecting(true)

    try {
      const result = await rejectVendorApplication({
        applicationId,
        expectedUpdatedAt,
        rejectionReason,
        adminNotes: adminNotes || undefined,
      })

      if (result.error) {
        toast.error(result.error)
        if (isStaleReviewError(result.error)) {
          setShowRejectDialog(false)
          router.refresh()
        }
        return
      }

      if (result.emailDelivered) {
        toast.success("Application rejected. Rejection email sent to the applicant.")
      } else {
        toast.warning("Application rejected, but the notification email could not be sent. Contact the applicant directly.", {
          duration: 10000,
        })
      }
      setShowRejectDialog(false)
      router.refresh()
      router.push('/admin/vendor-applications')
    } catch (error) {
      console.error('Error rejecting application:', error)
      toast.error("Failed to reject application")
    } finally {
      setIsRejecting(false)
    }
  }

  return (
    <>
      <div className="space-y-4">
        <div>
          <Label htmlFor="admin-notes">Admin Notes (Optional)</Label>
          <Textarea
            id="admin-notes"
            placeholder="Add any internal notes about this application..."
            value={adminNotes}
            onChange={(e) => setAdminNotes(e.target.value)}
            className="mt-2"
            rows={3}
          />
          <p className="text-xs text-muted-foreground mt-1">
            These notes are for internal use only
          </p>
        </div>

        <div className="flex gap-3">
          <Button
            className="flex-1"
            onClick={() => setShowApproveDialog(true)}
            disabled={isApproving || isRejecting}
          >
            {isApproving ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="mr-2 h-4 w-4" />
            )}
            Approve
          </Button>
          <Button
            variant="destructive"
            className="flex-1"
            onClick={() => setShowRejectDialog(true)}
            disabled={isApproving || isRejecting}
          >
            <XCircle className="mr-2 h-4 w-4" />
            Reject
          </Button>
        </div>
      </div>

      <ApproveConfirmDialog
        open={showApproveDialog}
        onOpenChange={setShowApproveDialog}
        businessName={businessName}
        isApproving={isApproving}
        onConfirm={handleApprove}
      />

      <Dialog open={showRejectDialog} onOpenChange={setShowRejectDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject Application</DialogTitle>
            <DialogDescription>
              Please provide a reason for rejecting this vendor application. This will be visible to the applicant.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div>
              <Label htmlFor="rejection-reason">Rejection Reason *</Label>
              <Textarea
                id="rejection-reason"
                placeholder="Please provide specific reasons for rejection..."
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                className="mt-2"
                rows={4}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowRejectDialog(false)}
              disabled={isRejecting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleReject}
              disabled={isRejecting || !rejectionReason.trim()}
            >
              {isRejecting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirm Rejection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}