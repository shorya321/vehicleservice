import { format } from "date-fns"
import { Ban, RotateCcw, ShieldCheck } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { createClient } from "@/lib/supabase/server"
import { toBookingTz } from "@/lib/utils/timezone"
import { SuspensionControls } from "./suspension-controls"

export interface SuspensionRow {
  id: string
  reason: string
  suspended_at: string
  suspended_by: string | null
  lifted_at: string | null
  lifted_by: string | null
  lift_note: string | null
}

const when = (iso: string): string => format(toBookingTz(iso), "PPP p")

interface SuspensionCardProps {
  vendorId: string
  businessName: string
  rows: SuspensionRow[]
  names: Record<string, string>
}

/** Presentational: current access state, the suspend/reinstate control and history. */
export function SuspensionCard({ vendorId, businessName, rows, names }: SuspensionCardProps) {
  const active = rows.find((row) => !row.lifted_at) ?? null
  const by = (id: string | null) => (id && names[id] ? ` by ${names[id]}` : "")

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Vendor Access
          {active ? (
            <Badge variant="destructive">Suspended</Badge>
          ) : (
            <Badge variant="default">Active</Badge>
          )}
        </CardTitle>
        <CardDescription>
          {active
            ? "Suspended vendors cannot be assigned or accept bookings, or create new offline bookings."
            : "This vendor can be assigned and accept bookings."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {active && (
          <div className="rounded-md border border-destructive/40 p-3 text-sm space-y-1">
            <p className="font-medium">
              Suspended on {when(active.suspended_at)}
              {by(active.suspended_by)}
            </p>
            <p className="text-muted-foreground whitespace-pre-wrap">{active.reason}</p>
          </div>
        )}

        <SuspensionControls vendorId={vendorId} businessName={businessName} suspended={!!active} />

        {rows.some((row) => row.lifted_at) && (
          <div className="space-y-3 pt-2">
            <p className="text-sm font-medium">Suspension history</p>
            {rows
              .filter((row) => row.lifted_at)
              .map((row) => (
                <div key={row.id} className="rounded-md border p-3 text-sm space-y-2">
                  <p className="flex items-start gap-2">
                    <Ban className="h-4 w-4 mt-0.5 text-destructive shrink-0" />
                    <span>
                      Suspended on {when(row.suspended_at)}
                      {by(row.suspended_by)}
                      <span className="block text-muted-foreground whitespace-pre-wrap">{row.reason}</span>
                    </span>
                  </p>
                  <p className="flex items-start gap-2">
                    <RotateCcw className="h-4 w-4 mt-0.5 text-emerald-600 shrink-0" />
                    <span>
                      Reinstated on {when(row.lifted_at as string)}
                      {by(row.lifted_by)}
                      {row.lift_note && (
                        <span className="block text-muted-foreground whitespace-pre-wrap">{row.lift_note}</span>
                      )}
                    </span>
                  </p>
                </div>
              ))}
          </div>
        )}
        {!active && rows.length === 0 && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5" />
            Never suspended
          </p>
        )}
      </CardContent>
    </Card>
  )
}

/** Loads the vendor's suspensions (admin RLS) and renders the card. Approved vendors only. */
export async function SuspensionSection({ vendorId, businessName }: { vendorId: string; businessName: string }) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("vendor_suspensions")
    .select("id, reason, suspended_at, suspended_by, lifted_at, lifted_by, lift_note")
    .eq("vendor_id", vendorId)
    .order("suspended_at", { ascending: false })

  if (error) {
    console.error("Error fetching vendor suspensions:", error)
  }
  const rows: SuspensionRow[] = data ?? []

  const adminIds = [
    ...new Set(rows.flatMap((row) => [row.suspended_by, row.lifted_by]).filter((v): v is string => !!v)),
  ]
  const names: Record<string, string> = {}
  if (adminIds.length > 0) {
    const { data: admins } = await supabase.from("profiles").select("id, full_name, email").in("id", adminIds)
    for (const admin of admins ?? []) names[admin.id] = admin.full_name || admin.email || "Admin"
  }

  return <SuspensionCard vendorId={vendorId} businessName={businessName} rows={rows} names={names} />
}
