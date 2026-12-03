const users = (count: number): string => `${count} user${count === 1 ? '' : 's'}`

/** Toast text after a bulk "Send Verification Email". */
export function verificationSummary(sent: number, skipped: number, failed: number): string {
  if (sent === 0 && failed === 0) {
    return skipped === 1 ? 'The selected user is already verified.' : 'All selected users are already verified.'
  }
  const parts = [`Verification email sent to ${users(sent)}.`]
  if (skipped > 0) parts.push(`${skipped} already verified, skipped.`)
  if (failed > 0) parts.push(`${failed} could not be sent, try again.`)
  return parts.join(' ')
}
