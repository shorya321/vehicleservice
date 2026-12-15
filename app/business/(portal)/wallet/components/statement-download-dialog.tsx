'use client'

/**
 * Statement Download Dialog
 * Button and month picker for the monthly wallet statement PDF
 *
 * SCOPE: Business module ONLY
 */

import { useState } from 'react'
import { Download, FileText, Loader2 } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/business/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/app/business/(portal)/components/ui/select'
import type { StatementMonth } from '@/lib/business/wallet/statement-months'
import { downloadPdf } from '../lib/download-pdf'

interface StatementDownloadDialogProps {
  /** Newest first, never empty. */
  months: StatementMonth[]
}

export function StatementDownloadDialog({ months }: StatementDownloadDialogProps) {
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(months[0].value)
  const [isDownloading, setIsDownloading] = useState(false)

  const handleDownload = async () => {
    setIsDownloading(true)
    const saved = await downloadPdf(`/api/business/wallet/statements/${month}`)
    setIsDownloading(false)
    if (saved) setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <FileText className="mr-2 h-4 w-4" />
          Download Statement
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[420px] bg-card border-border rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-foreground text-xl font-semibold">
            Download Statement
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            A PDF of every wallet transaction in the month you choose.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-5 py-4">
          <div className="space-y-2">
            <Label htmlFor="statement-month" className="text-foreground text-sm font-medium">
              Month
            </Label>
            <Select value={month} onValueChange={setMonth} disabled={isDownloading}>
              <SelectTrigger id="statement-month">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {months.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            onClick={handleDownload}
            disabled={isDownloading}
            className="w-full h-11 hover:bg-primary/90 disabled:opacity-50"
          >
            {isDownloading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Preparing PDF...
              </>
            ) : (
              <>
                <Download className="mr-2 h-4 w-4" />
                Download PDF
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
