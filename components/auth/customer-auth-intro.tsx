import * as React from "react"
import Link from "next/link"
import { FORM_COPY, type CustomerAuthScreen } from "./customer-auth-content"

interface CustomerAuthIntroProps {
  screen: CustomerAuthScreen
  /** Lets a paragraph double as a field description (reset uses it). */
  bodyId?: string
  /**
   * Login and register: no eyebrow, a smaller title, and the summary shown
   * below 1024px only, because the left panel says the same on desktop.
   */
  compact?: boolean
}

export function CustomerAuthIntro({ screen, bodyId, compact = false }: CustomerAuthIntroProps): React.JSX.Element {
  const copy = FORM_COPY[screen]

  return (
    <>
      {!compact && (
        <p className="cauth-eyebrow">
          {copy.eyebrow}
          {copy.eyebrowAccent && <span> · {copy.eyebrowAccent}</span>}
        </p>
      )}
      <h1 className={compact ? "cauth-title cauth-title--compact" : "cauth-title"}>
        {copy.title}
        {copy.titleAccent && <>{" "}<em className="cauth-title-accent">{copy.titleAccent}</em></>}
      </h1>
      <p id={bodyId} className={compact ? "cauth-summary cauth-summary--mobile" : "cauth-summary"}>{copy.body}</p>
    </>
  )
}

interface CustomerAuthTrustProps {
  screen: CustomerAuthScreen
  /** Shown below 1024px only; the left panel's beats cover it on desktop. */
  compact?: boolean
}

export function CustomerAuthTrust({ screen, compact = false }: CustomerAuthTrustProps): React.JSX.Element {
  const items = FORM_COPY[screen].trust

  if (items.length === 0) {
    return (
      <p className="cauth-help">
        Need help? <Link href="/contact" className="cauth-link">Contact support</Link>
      </p>
    )
  }

  return (
    <ul className={compact ? "cauth-trust cauth-trust--mobile" : "cauth-trust"}>
      {items.map((item) => <li key={item}>{item}</li>)}
    </ul>
  )
}
