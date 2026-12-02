import { format } from "date-fns"
import { History, RotateCcw, XCircle, FileText } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { toBookingTz } from "@/lib/utils/timezone"

/** One superseded decision, as archive_vendor_application_review() writes it on resubmit. */
export interface EarlierDecisionEntry {
  status?: string | null
  rejection_reason?: string | null
  admin_notes?: string | null
  reviewed_at?: string | null
  reviewed_by?: string | null
  resubmitted_at?: string | null
}

interface EarlierDecisionsProps {
  entries: EarlierDecisionEntry[]
  /** reviewed_by id -> display name, for the entries whose reviewer could be read. */
  reviewerNames: Record<string, string>
}

const when = (iso: string | null | undefined): string | null =>
  iso ? format(toBookingTz(iso), "PPP p") : null

/**
 * Decisions this application had before the applicant resubmitted it. The current
 * decision is on the Review History card; these are the ones the resubmit cleared,
 * kept in review_history. Newest first, so the rejection being answered is on top.
 */
export function EarlierDecisions({ entries, reviewerNames }: EarlierDecisionsProps) {
  if (entries.length === 0) return null
  const newestFirst = [...entries].reverse()

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <History className="h-4 w-4" />
          Earlier Decisions
        </CardTitle>
        <CardDescription>
          Decisions made before the applicant updated and resubmitted this application
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {newestFirst.map((entry, index) => {
          const reviewer = entry.reviewed_by ? reviewerNames[entry.reviewed_by] : undefined
          const decidedAt = when(entry.reviewed_at)
          const resubmittedAt = when(entry.resubmitted_at)
          return (
            <div key={`${entry.reviewed_at ?? ""}-${index}`} className="space-y-3 rounded-md border p-4">
              <div className="flex items-start gap-3">
                <XCircle className="h-4 w-4 text-destructive mt-0.5" />
                <div className="flex-1 space-y-1">
                  <p className="text-sm font-medium">
                    <span className="capitalize">{entry.status ?? "Decision"}</span>
                    {decidedAt && <span className="font-normal text-muted-foreground"> on {decidedAt}</span>}
                    {reviewer && <span className="font-normal text-muted-foreground"> by {reviewer}</span>}
                  </p>
                  {entry.rejection_reason && (
                    <p className="text-sm text-muted-foreground whitespace-pre-wrap">{entry.rejection_reason}</p>
                  )}
                </div>
              </div>
              {entry.admin_notes && (
                <div className="flex items-start gap-3">
                  <FileText className="h-4 w-4 text-muted-foreground mt-0.5" />
                  <div className="flex-1">
                    <p className="text-sm font-medium mb-1">Admin Notes</p>
                    <p className="text-sm text-muted-foreground whitespace-pre-wrap">{entry.admin_notes}</p>
                  </div>
                </div>
              )}
              {resubmittedAt && (
                <div className="flex items-center gap-3 text-sm text-muted-foreground">
                  <RotateCcw className="h-4 w-4" />
                  Resubmitted by the applicant on {resubmittedAt}
                </div>
              )}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
