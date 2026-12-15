/**
 * Downloads a wallet PDF, or shows why it could not.
 *
 * Fetched rather than opened as a link, so an error is a message on the page instead of a
 * tab full of JSON.
 *
 * SCOPE: Business module ONLY
 */

import { toast } from 'sonner'

function fileNameFrom(response: Response): string {
  return response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'wallet.pdf'
}

/** @returns whether the file was saved */
export async function downloadPdf(url: string): Promise<boolean> {
  try {
    const response = await fetch(url)

    // An expired session can come back as a login page with a 200, which must not be saved.
    if (!response.ok || !response.headers.get('Content-Type')?.includes('application/pdf')) {
      throw new Error(`Expected a PDF from ${url}, got ${response.status}`)
    }

    const objectUrl = URL.createObjectURL(await response.blob())
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = fileNameFrom(response)
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(objectUrl)
    return true
  } catch (error) {
    console.error('PDF download failed:', error)
    toast.error('Could not download the PDF. Please try again.')
    return false
  }
}
