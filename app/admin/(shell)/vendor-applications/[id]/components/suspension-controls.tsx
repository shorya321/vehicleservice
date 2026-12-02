"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Ban, Loader2, RotateCcw } from "lucide-react"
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
import { suspendVendor, reinstateVendor } from "../suspension-actions"

interface SuspensionControlsProps {
  vendorId: string
  businessName: string
  suspended: boolean
}

type Mode = "suspend" | "reinstate" | null

/** Suspend (reason required) or reinstate (note optional) an approved vendor. */
export function SuspensionControls({ vendorId, businessName, suspended }: SuspensionControlsProps) {
  const router = useRouter()
  const [mode, setMode] = useState<Mode>(null)
  const [text, setText] = useState("")
  const [isSaving, setIsSaving] = useState(false)

  const close = () => {
    if (isSaving) return
    setMode(null)
    setText("")
  }

  const handleConfirm = async () => {
    if (mode === "suspend" && !text.trim()) {
      toast.error("Please give a reason. The vendor will see it.")
      return
    }
    setIsSaving(true)
    try {
      const result =
        mode === "suspend"
          ? await suspendVendor({ vendorId, reason: text })
          : await reinstateVendor({ vendorId, note: text })

      if ("error" in result && result.error) {
        // A blocked suspend names the open trips; leave it up long enough to read.
        toast.error(result.error, { duration: "blocked" in result ? 12000 : 6000 })
        return
      }
      const emailed = "emailDelivered" in result && result.emailDelivered
      const verb = mode === "suspend" ? "suspended" : "reinstated"
      toast.success(
        `${businessName} ${verb}.${emailed ? " The vendor was emailed." : " The email could not be sent."}`,
      )
      setMode(null)
      setText("")
      router.refresh()
    } catch (error) {
      console.error(error)
      toast.error("Something went wrong. Please try again.")
    } finally {
      setIsSaving(false)
    }
  }

  const isSuspend = mode === "suspend"

  return (
    <>
      {suspended ? (
        <Button className="w-full" onClick={() => setMode("reinstate")}>
          <RotateCcw className="mr-2 h-4 w-4" />
          Reinstate Vendor
        </Button>
      ) : (
        <Button variant="destructive" className="w-full" onClick={() => setMode("suspend")}>
          <Ban className="mr-2 h-4 w-4" />
          Suspend Vendor
        </Button>
      )}

      <Dialog open={mode !== null} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{isSuspend ? `Suspend ${businessName}?` : `Reinstate ${businessName}?`}</DialogTitle>
            <DialogDescription>
              {isSuspend
                ? "They keep their login, data and history, but cannot be assigned bookings, accept bookings or create new offline bookings until reinstated. A vendor with pending or upcoming trips cannot be suspended."
                : "They can be assigned and accept bookings again straight away."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="suspension-text">
              {isSuspend ? "Reason (shown to the vendor)" : "Note to the vendor (optional)"}
            </Label>
            <Textarea
              id="suspension-text"
              value={text}
              maxLength={2000}
              rows={4}
              onChange={(event) => setText(event.target.value)}
              placeholder={isSuspend ? "e.g. Trade licence expired on 30 Nov. Upload the renewed licence." : ""}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={isSaving}>
              Cancel
            </Button>
            <Button
              variant={isSuspend ? "destructive" : "default"}
              onClick={handleConfirm}
              disabled={isSaving || (isSuspend && !text.trim())}
            >
              {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isSuspend ? "Confirm Suspension" : "Confirm Reinstatement"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
