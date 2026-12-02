import { toBookingTz } from '@/lib/utils/timezone'
import { notFound } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { VendorApplicationActions } from "./components/vendor-application-actions"
import { EarlierDecisions, type EarlierDecisionEntry } from "./components/earlier-decisions"
import { SuspensionSection } from "./components/suspension-section"
import {
  Building2,
  Mail,
  Phone,
  MapPin,
  FileText,
  Calendar,
  User,
  ArrowLeft,
  Clock,
  CheckCircle2,
  XCircle,
  Shield,
  CreditCard,
  FileCheck,
  AlertCircle,
  BanknoteIcon,
} from "lucide-react"
import Link from "next/link"
import { format, formatDistanceToNow } from "date-fns"

/** Shape app/become-vendor/actions.ts writes into the documents jsonb column. */
interface VendorDocuments {
  trade_license_number?: string | null
  trade_license_expiry?: string | null
  insurance_policy_number?: string | null
  insurance_expiry?: string | null
}

/** Shape app/become-vendor/actions.ts writes into the banking_details jsonb column. */
interface VendorBankingDetails {
  bank_name?: string | null
  account_holder_name?: string | null
  account_number?: string | null
  iban?: string | null
  swift_code?: string | null
}

interface PageProps {
  params: Promise<{ id: string }>
}

export default async function VendorApplicationReviewPage({ params }: PageProps) {
  const { id } = await params
  const supabase = await createClient()

  // Get application with user and reviewer info
  const { data: application, error } = await supabase
    .from('vendor_applications')
    .select(`
      *,
      user:profiles!vendor_applications_user_id_fkey(
        id,
        email,
        full_name,
        phone,
        created_at,
        email_verified,
        status
      ),
      reviewer:profiles!vendor_applications_reviewed_by_fkey(full_name, email)
    `)
    .eq('id', id)
    .single()

  if (error || !application) {
    notFound()
  }

  const documents = application.documents as VendorDocuments | null

  // Decisions the applicant's resubmits cleared (archive_vendor_application_review).
  const earlierDecisions = Array.isArray(application.review_history)
    ? (application.review_history as EarlierDecisionEntry[])
    : []
  const reviewerIds = [
    ...new Set(earlierDecisions.map((entry) => entry.reviewed_by).filter((v): v is string => Boolean(v))),
  ]
  const reviewerNames: Record<string, string> = {}
  if (reviewerIds.length > 0) {
    const { data: reviewers, error: reviewersError } = await supabase
      .from('profiles')
      .select('id, full_name, email')
      .in('id', reviewerIds)
    if (reviewersError) {
      // Names are a nicety; the decisions still show without them.
      console.error('Error fetching earlier reviewers:', reviewersError)
    }
    for (const reviewer of reviewers ?? []) {
      reviewerNames[reviewer.id] = reviewer.full_name || reviewer.email || 'Admin'
    }
  }
  const bankingDetails = application.banking_details as VendorBankingDetails | null

  const statusConfig = {
    pending: {
      color: "secondary",
      icon: Clock,
      label: "Pending Review",
    },
    approved: {
      color: "default",
      icon: CheckCircle2,
      label: "Approved",
    },
    rejected: {
      color: "destructive",
      icon: XCircle,
      label: "Rejected",
    },
  } as const

  const status = application.status as keyof typeof statusConfig
  const StatusIcon = statusConfig[status].icon

  // `update_updated_at_column` bumps updated_at on every write, including admin
  // approve/reject, so for approved/rejected rows it just means "when it was
  // reviewed". Only while pending does a later updated_at prove the applicant
  // edited after submitting. The 1s tolerance absorbs insert-time jitter between
  // the two column defaults.
  const editedAfterSubmission =
    status === 'pending' &&
    new Date(application.updated_at).getTime() - new Date(application.created_at).getTime() > 1000

  return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/admin/vendor-applications">
              <ArrowLeft className="h-4 w-4" />
              <span className="sr-only">Back</span>
            </Link>
          </Button>
          <div className="space-y-2">
            <h1 className="text-3xl font-bold tracking-tight">Review Vendor Application</h1>
            <p className="text-muted-foreground">
              Review application from {application.business_name}
            </p>
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {/* Main Content - 2 columns */}
          <div className="md:col-span-2 space-y-6">
            {/* Business Information */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Business Information</CardTitle>
                <Badge variant={statusConfig[status].color as any}>
                  <StatusIcon className="mr-1 h-3 w-3" />
                  {statusConfig[status].label}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <Building2 className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-sm font-medium">Business Name</p>
                      <p className="text-sm text-muted-foreground">{application.business_name}</p>
                    </div>
                  </div>

                  {application.business_email && (
                    <div className="flex items-start gap-3">
                      <Mail className="h-4 w-4 text-muted-foreground mt-0.5" />
                      <div className="space-y-1">
                        <p className="text-sm font-medium">Business Email</p>
                        <p className="text-sm text-muted-foreground">{application.business_email}</p>
                      </div>
                    </div>
                  )}

                  {application.business_phone && (
                    <div className="flex items-start gap-3">
                      <Phone className="h-4 w-4 text-muted-foreground mt-0.5" />
                      <div className="space-y-1">
                        <p className="text-sm font-medium">Business Phone</p>
                        <p className="text-sm text-muted-foreground">{application.business_phone}</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  {(application.business_address || application.business_city) && (
                    <div className="flex items-start gap-3">
                      <MapPin className="h-4 w-4 text-muted-foreground mt-0.5" />
                      <div className="space-y-1">
                        <p className="text-sm font-medium">Business Location</p>
                        <p className="text-sm text-muted-foreground">
                          {[application.business_address, application.business_city]
                            .filter(Boolean)
                            .join(", ")}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex items-start gap-3">
                    <Calendar className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-sm font-medium">Submitted On</p>
                      <p className="text-sm text-muted-foreground">
                        {format(toBookingTz(application.created_at), 'PPP')}
                      </p>
                    </div>
                  </div>

                  {editedAfterSubmission && (
                    <div className="flex items-start gap-3">
                      <AlertCircle className="h-4 w-4 text-destructive mt-0.5" />
                      <div className="space-y-1">
                        <p className="text-sm font-medium">Last Edited</p>
                        <p className="text-sm text-muted-foreground">
                          {format(toBookingTz(application.updated_at), 'PPP p')}{" "}
                          ({formatDistanceToNow(new Date(application.updated_at), { addSuffix: true })})
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {application.business_description && (
                <div className="pt-4 border-t">
                  <div className="flex items-start gap-3">
                    <FileText className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <div className="flex-1">
                      <p className="text-sm font-medium mb-1">Business Description</p>
                      <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                        {application.business_description}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {application.registration_number && (
                <div className="pt-4 border-t">
                  <div className="flex items-start gap-3">
                    <FileCheck className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-sm font-medium">Business Registration Number</p>
                      <p className="text-sm text-muted-foreground">{application.registration_number}</p>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Documents & Licenses */}
          <Card>
            <CardHeader>
              <CardTitle>Documents & Licenses</CardTitle>
              <CardDescription>
                Required documentation for vendor verification
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {documents ? (
                <>
                  {/* Trade License */}
                  <div className="space-y-3">
                    <div className="flex items-start gap-3">
                      <Shield className="h-4 w-4 text-muted-foreground mt-0.5" />
                      <div className="flex-1">
                        <p className="text-sm font-medium">Trade License</p>
                        <div className="mt-1 space-y-1">
                          <p className="text-sm text-muted-foreground">
                            Number: {documents.trade_license_number || 'Not provided'}
                          </p>
                          {documents.trade_license_expiry && (
                            <div className="text-sm text-muted-foreground flex items-center gap-2">
                              Expires: {format(new Date(documents.trade_license_expiry), 'PPP')}
                              {new Date(documents.trade_license_expiry) < new Date() && (
                                <Badge variant="destructive" className="text-xs">
                                  <AlertCircle className="mr-1 h-3 w-3" />
                                  Expired
                                </Badge>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Insurance */}
                  <div className="pt-3 border-t">
                    <div className="flex items-start gap-3">
                      <CreditCard className="h-4 w-4 text-muted-foreground mt-0.5" />
                      <div className="flex-1">
                        <p className="text-sm font-medium">Insurance Policy</p>
                        <div className="mt-1 space-y-1">
                          <p className="text-sm text-muted-foreground">
                            Policy Number: {documents.insurance_policy_number || 'Not provided'}
                          </p>
                          {documents.insurance_expiry && (
                            <div className="text-sm text-muted-foreground flex items-center gap-2">
                              Expires: {format(new Date(documents.insurance_expiry), 'PPP')}
                              {new Date(documents.insurance_expiry) < new Date() && (
                                <Badge variant="destructive" className="text-xs">
                                  <AlertCircle className="mr-1 h-3 w-3" />
                                  Expired
                                </Badge>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">No documents provided</p>
              )}
            </CardContent>
          </Card>

          {/* Banking Details */}
          {bankingDetails && Object.values(bankingDetails).some(v => v) && (
            <Card>
              <CardHeader>
                <CardTitle>Banking Details</CardTitle>
                <CardDescription>
                  Payment account information
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {bankingDetails.bank_name && (
                  <div className="flex items-start gap-3">
                    <BanknoteIcon className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-sm font-medium">Bank Name</p>
                      <p className="text-sm text-muted-foreground">{bankingDetails.bank_name}</p>
                    </div>
                  </div>
                )}

                {bankingDetails.account_holder_name && (
                  <div className="flex items-start gap-3">
                    <User className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-sm font-medium">Account Holder</p>
                      <p className="text-sm text-muted-foreground">{bankingDetails.account_holder_name}</p>
                    </div>
                  </div>
                )}

                {bankingDetails.account_number && (
                  <div className="flex items-start gap-3">
                    <FileText className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-sm font-medium">Account Number</p>
                      <p className="text-sm text-muted-foreground font-mono">{bankingDetails.account_number}</p>
                    </div>
                  </div>
                )}

                {bankingDetails.iban && (
                  <div className="flex items-start gap-3">
                    <FileText className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-sm font-medium">IBAN</p>
                      <p className="text-sm text-muted-foreground font-mono">{bankingDetails.iban}</p>
                    </div>
                  </div>
                )}

                {bankingDetails.swift_code && (
                  <div className="flex items-start gap-3">
                    <FileText className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-sm font-medium">SWIFT Code</p>
                      <p className="text-sm text-muted-foreground font-mono">{bankingDetails.swift_code}</p>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Review History */}
          {(application.reviewed_at || application.rejection_reason || application.admin_notes) && (
            <Card>
              <CardHeader>
                <CardTitle>Review History</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {application.reviewed_at && (
                  <div className="flex items-start gap-3">
                    <Calendar className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-sm font-medium">Reviewed On</p>
                      <p className="text-sm text-muted-foreground">
                        {format(toBookingTz(application.reviewed_at), 'PPP')} by{" "}
                        {application.reviewer?.full_name || application.reviewer?.email || 'Admin'}
                      </p>
                    </div>
                  </div>
                )}

                {application.rejection_reason && (
                  <div className="flex items-start gap-3">
                    <XCircle className="h-4 w-4 text-destructive mt-0.5" />
                    <div className="flex-1">
                      <p className="text-sm font-medium mb-1">Rejection Reason</p>
                      <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                        {application.rejection_reason}
                      </p>
                    </div>
                  </div>
                )}

                {application.admin_notes && (
                  <div className="flex items-start gap-3">
                    <FileText className="h-4 w-4 text-muted-foreground mt-0.5" />
                    <div className="flex-1">
                      <p className="text-sm font-medium mb-1">Admin Notes</p>
                      <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                        {application.admin_notes}
                      </p>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <EarlierDecisions entries={earlierDecisions} reviewerNames={reviewerNames} />
        </div>

          {/* Sidebar - 1 column */}
          <div className="space-y-6">
          {/* Applicant Information */}
          <Card>
            <CardHeader>
              <CardTitle>Applicant Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-start gap-3">
                <User className="h-4 w-4 text-muted-foreground mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium">Name</p>
                  <p className="text-sm text-muted-foreground">
                    {application.user?.full_name || 'Not provided'}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Mail className="h-4 w-4 text-muted-foreground mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-medium">Email</p>
                  <p className="text-sm text-muted-foreground">{application.user?.email}</p>
                </div>
              </div>

              {application.user?.phone && (
                <div className="flex items-start gap-3">
                  <Phone className="h-4 w-4 text-muted-foreground mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium">Phone</p>
                    <p className="text-sm text-muted-foreground">{application.user.phone}</p>
                  </div>
                </div>
              )}

              <div className="pt-3 border-t space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Account Status</span>
                  <Badge variant={application.user?.status === 'active' ? 'default' : 'secondary'}>
                    {application.user?.status || 'Unknown'}
                  </Badge>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Email Verified</span>
                  <Badge variant={application.user?.email_verified ? 'default' : 'secondary'}>
                    {application.user?.email_verified ? 'Yes' : 'No'}
                  </Badge>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Member Since</span>
                  <span>
                    {application.user?.created_at
                      ? format(toBookingTz(application.user.created_at), 'MMM yyyy')
                      : 'N/A'}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Suspend / reinstate: approved vendors only */}
          {status === 'approved' && (
            <SuspensionSection vendorId={id} businessName={application.business_name} />
          )}

          {/* Actions */}
          {status === 'pending' && (
            <Card>
              <CardHeader>
                <CardTitle>Actions</CardTitle>
                <CardDescription>
                  Review and take action on this application
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {editedAfterSubmission && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Edited after submission</AlertTitle>
                    <AlertDescription>
                      The applicant changed this application after submitting it. Review the
                      details above as they stand now before approving or rejecting.
                    </AlertDescription>
                  </Alert>
                )}
                <VendorApplicationActions
                  applicationId={id}
                  expectedUpdatedAt={application.updated_at}
                  businessName={application.business_name}
                />
              </CardContent>
            </Card>
          )}
          </div>
        </div>
      </div>
  )
}