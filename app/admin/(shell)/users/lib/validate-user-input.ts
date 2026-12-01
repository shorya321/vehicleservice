import { z } from "zod"
import { isValidPhone } from "@/lib/validation/phone"
import type { UserFormData } from "@/lib/types/user"

/**
 * Rules for the Admin > Users create/edit form, shared by the form (instant
 * feedback) and the server actions (enforcement). Lives outside the "use server"
 * file because that file may only export async functions.
 */

export const NAME_MIN_LENGTH = 2
export const NAME_MAX_LENGTH = 100

const emailSchema = z.string().email().max(254)

function isValidEmail(value: string): boolean {
  return emailSchema.safeParse(value).success
}

/** Business users keep their company phone on the business account. */
export function isPhoneOptional(role: UserFormData["role"] | undefined): boolean {
  return role === "business"
}

/** Returns the first problem with the form data, or null when it is valid. */
export function validateUserInput(data: UserFormData): string | null {
  const email = data.email?.trim() ?? ""
  if (!email) return "Email is required"
  if (!isValidEmail(email)) return "Enter a valid email address"

  const name = data.full_name?.trim() ?? ""
  if (!name) return "Full name is required"
  if (name.length < NAME_MIN_LENGTH) return `Full name must be at least ${NAME_MIN_LENGTH} characters`
  if (name.length > NAME_MAX_LENGTH) return `Full name must be ${NAME_MAX_LENGTH} characters or fewer`

  const phone = data.phone?.trim() ?? ""
  if ((phone || !isPhoneOptional(data.role)) && !isValidPhone(phone)) {
    return "Enter a valid phone number"
  }

  if (data.role === "vendor") {
    const businessPhone = data.business_profile?.business_phone?.trim()
    if (businessPhone && !isValidPhone(businessPhone)) {
      return "Enter a valid business phone number"
    }
    const businessEmail = data.business_profile?.business_email?.trim()
    if (businessEmail && !isValidEmail(businessEmail)) {
      return "Enter a valid business email address"
    }
  }

  return null
}

/** Returns a copy with email, name and business email trimmed. Call after validating. */
export function trimUserInput<T extends UserFormData>(data: T): T {
  return {
    ...data,
    email: data.email.trim(),
    full_name: data.full_name.trim(),
    ...(data.business_profile
      ? {
          business_profile: {
            ...data.business_profile,
            business_email: data.business_profile.business_email?.trim(),
          },
        }
      : {}),
  }
}
