"use client"

import { createContext, useContext, ReactNode } from "react"

export interface VendorData {
  user?: {
    email?: string
    profile?: {
      full_name?: string
      avatar_url?: string | null
    }
  }
  vendorApplication?: {
    id?: string
    business_name?: string
    status?: string
  }
  /** Set while an admin has suspended this vendor (vendor_suspensions). */
  suspension?: {
    reason: string
    suspended_at: string
  } | null
}

const VendorDataContext = createContext<VendorData>({})

export function VendorDataProvider({
  children,
  data,
}: {
  children: ReactNode
  data: VendorData
}) {
  return (
    <VendorDataContext.Provider value={data}>
      {children}
    </VendorDataContext.Provider>
  )
}

export function useVendorData() {
  return useContext(VendorDataContext)
}
