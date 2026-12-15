'use client'

/**
 * Invoice Download Button
 * Downloads the PDF invoice of one wallet transaction
 *
 * SCOPE: Business module ONLY
 */

import { useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { Button } from '@/components/business/ui/button'
import { downloadPdf } from '../../lib/download-pdf'

interface InvoiceDownloadButtonProps {
  transactionId: string
  /** What the row is, for screen readers: every row has the same icon. */
  description: string
}

export function InvoiceDownloadButton({ transactionId, description }: InvoiceDownloadButtonProps) {
  const [isDownloading, setIsDownloading] = useState(false)

  const handleDownload = async () => {
    setIsDownloading(true)
    await downloadPdf(`/api/business/wallet/transactions/${transactionId}/invoice`)
    setIsDownloading(false)
  }

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={handleDownload}
      disabled={isDownloading}
      title="Download invoice"
      aria-label={`Download invoice: ${description}`}
      className="-ml-2 h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted"
    >
      {isDownloading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <Download className="h-4 w-4" />
      )}
    </Button>
  )
}
