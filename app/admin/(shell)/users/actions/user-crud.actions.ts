"use server"

import { createClient } from "@/lib/supabase/server"
import { createAdminClient } from "@/lib/supabase/admin"
import { 
  User, 
  UserFilters, 
  PaginatedUsers, 
  CreateUserData,
  UserFormData,
  UserUpdate
} from "@/lib/types/user"
import { toStoredPhone } from "@/lib/validation/phone"
import { revalidatePath } from "next/cache"
import { trimUserInput, validateUserInput } from "../lib/validate-user-input"

const EMAIL_TAKEN_ERROR = 'That email is already used by another account'

export async function getUsers(filters: UserFilters = {}): Promise<PaginatedUsers> {
  const supabase = await createClient()
  
  const { 
    search = '', 
    role = 'all', 
    status = 'all', 
    page = 1, 
    limit = 10,
    emailVerified,
    twoFactorEnabled,
    hasSignedIn
  } = filters as any

  // Build query
  let query = supabase
    .from('profiles')
    .select('*', { count: 'exact' })

  // Apply search filter
  if (search) {
    query = query.or(`email.ilike.%${search}%,full_name.ilike.%${search}%,phone.ilike.%${search}%`)
  }

  // Apply role filter
  if (role !== 'all') {
    query = query.eq('role', role)
  }

  // Apply status filter  
  if (status !== 'all') {
    query = query.eq('status', status)
  }

  // Apply advanced filters
  if (emailVerified !== undefined) {
    query = query.eq('email_verified', emailVerified)
  }

  if (twoFactorEnabled !== undefined) {
    query = query.eq('two_factor_enabled', twoFactorEnabled)
  }

  if (hasSignedIn !== undefined) {
    if (hasSignedIn) {
      query = query.not('last_sign_in_at', 'is', null)
    } else {
      query = query.is('last_sign_in_at', null)
    }
  }

  // Apply pagination
  const from = (page - 1) * limit
  const to = from + limit - 1
  
  query = query
    .order('created_at', { ascending: false })
    .range(from, to)

  const { data: users, error, count } = await query

  if (error) {
    console.error('Error fetching users:', error)
    throw new Error('Failed to fetch users')
  }

  return {
    users: users || [],
    total: count || 0,
    page,
    limit,
    totalPages: Math.ceil((count || 0) / limit)
  }
}

export async function getUser(id: string): Promise<User | null> {
  const supabase = await createClient()
  
  const { data: user, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', id)
    .single()

  if (error) {
    console.error('Error fetching user:', error)
    return null
  }

  return user
}

export async function createUser(input: CreateUserData) {
  const adminClient = createAdminClient()

  // Validate before anything is written, so a refused create leaves no auth user.
  const inputError = validateUserInput(input)
  if (inputError) {
    return { error: inputError }
  }
  const data = trimUserInput(input)

  try {
    let password: string | undefined
    let temporaryPassword: string | undefined
    
    // Handle password based on selected option
    if (data.password_option === 'generate') {
      // Import at runtime to avoid issues with server/client code
      const { generateSecurePassword } = await import('@/lib/utils/password')
      temporaryPassword = generateSecurePassword(12)
      password = temporaryPassword
    } else if (data.password_option === 'custom') {
      password = data.password
      if (!password) {
        return { error: 'Password is required when using custom password option' }
      }
    } else if (data.password_option === 'reset_link') {
      // Generate a temporary password even for reset link option
      // This ensures the user account is created with a password
      const { generateSecurePassword } = await import('@/lib/utils/password')
      password = generateSecurePassword(16)
    }

    // Create auth user with metadata
    const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
      email: data.email,
      password: password,
      email_confirm: data.password_option === 'reset_link' ? false : true, // Auto-confirm if not using reset link
      user_metadata: {
        full_name: data.full_name
      }
    })

    if (authError) {
      return { error: authError.message }
    }

    if (!authData.user) {
      return { error: 'Failed to create user' }
    }

    // Create/update profile using admin client to bypass RLS
    const { error: profileError } = await adminClient
      .from('profiles')
      .upsert({
        id: authData.user.id,
        email: data.email,
        full_name: data.full_name,
        phone: toStoredPhone(data.phone),
        role: data.role,
        status: data.status,
        email_verified: data.password_option === 'reset_link' ? false : true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })

    if (profileError) {
      console.error('Profile creation error:', profileError)
      // Try to delete the auth user if profile creation fails
      await adminClient.auth.admin.deleteUser(authData.user.id)
      return { error: 'Failed to create user profile' }
    }

    // Create vendor application if user is a vendor
    if (data.role === 'vendor' && data.business_profile) {
      // Create vendor application with approved status
      const { data: vendorApp, error: appError } = await adminClient
        .from('vendor_applications')
        .insert({
          user_id: authData.user.id,
          business_name: data.business_profile.business_name,
          business_email: data.business_profile.business_email || data.email,
          business_phone: toStoredPhone(data.business_profile.business_phone || data.phone),
          business_address: data.business_profile.business_address || null,
          business_city: data.business_profile.business_city || null,
          business_country_code: data.business_profile.business_country_code || 'AE',
          business_description: data.business_profile.business_description || null,
          status: 'approved',
          reviewed_at: new Date().toISOString(),
          admin_notes: 'Created directly by admin',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .select()
        .single()

      if (appError) {
        console.error('Vendor application creation error:', appError)
        // Don't fail the user creation, but log the error
      }
    }

    // Send our own reset email (not Supabase's recovery link, which
    // /reset-password does not accept). Using the link also confirms the email.
    // The user exists either way, so a failed send is reported, not fatal.
    let resetLinkSent: boolean | undefined
    if (data.password_option === 'reset_link') {
      // Loaded here, like generateSecurePassword above: only this path needs the mailer.
      const { deliverPasswordReset } = await import("../password-reset-delivery")
      const delivered = await deliverPasswordReset(adminClient, {
        email: authData.user.email ?? data.email,
        full_name: data.full_name,
      })
      resetLinkSent = !delivered.error
    }

    revalidatePath('/admin/users')
    
    return { 
      success: true, 
      userId: authData.user.id,
      temporaryPassword: temporaryPassword,
      passwordOption: data.password_option,
      resetLinkSent
    }
  } catch (error) {
    console.error('Create user error:', error)
    return { error: 'An unexpected error occurred' }
  }
}

export async function updateUser(id: string, input: UserFormData) {
  const supabase = await createClient()
  const adminClient = createAdminClient()

  const inputError = validateUserInput(input)
  if (inputError) {
    return { error: inputError }
  }
  const data = trimUserInput(input)

  try {
    // Get current user data
    const { data: currentUser } = await supabase
      .from('profiles')
      .select('email, role')
      .eq('id', id)
      .single()

    if (!currentUser) {
      return { error: 'User not found' }
    }

    // Change the login email first: if it is refused (e.g. already taken), nothing
    // else has been written yet. Auth stores emails lowercased, so case alone is
    // not a change.
    const previousEmail = currentUser.email ?? ''
    const emailChanged = previousEmail.toLowerCase() !== data.email.toLowerCase()
    if (emailChanged) {
      // Auth answers a duplicate email with a generic 500, so check profiles first.
      // Escape LIKE wildcards: `_` is common in real addresses.
      const emailPattern = data.email.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)
      const { data: sameEmail, error: lookupError } = await adminClient
        .from('profiles')
        .select('id')
        .ilike('email', emailPattern)
        .neq('id', id)
        .limit(1)
      if (lookupError) {
        console.error('Email lookup error:', lookupError.message)
        return { error: 'Failed to update email' }
      }
      if (sameEmail && sameEmail.length > 0) {
        return { error: EMAIL_TAKEN_ERROR }
      }

      const { error: authError } = await adminClient.auth.admin.updateUserById(id, { email: data.email })
      if (authError) {
        const taken = authError.code === 'email_exists' || /already/i.test(authError.message)
        if (!taken) console.error('Update user email error:', authError.message)
        return { error: taken ? EMAIL_TAKEN_ERROR : 'Failed to update email' }
      }
    }

    // Update profile
    const { error } = await supabase
      .from('profiles')
      .update({
        full_name: data.full_name,
        phone: toStoredPhone(data.phone),
        role: data.role,
        status: data.status,
        ...(emailChanged ? { email: data.email } : {}),
        updated_at: new Date().toISOString()
      } as UserUpdate)
      .eq('id', id)

    if (error) {
      // Keep the login and the profile on the same email.
      if (emailChanged) {
        const { error: revertError } = await adminClient.auth.admin.updateUserById(id, { email: previousEmail })
        if (revertError) console.error('Failed to restore login email after profile error:', revertError.message)
      }
      return { error: 'Failed to update user' }
    }

    // Handle vendor application and business profile updates
    if (data.role === 'vendor' && data.business_profile) {
      // Check if vendor application exists
      const { data: existingApp } = await supabase
        .from('vendor_applications')
        .select('id')
        .eq('user_id', id)
        .single()

      if (existingApp) {
        // Update existing vendor application
        const { error: appUpdateError } = await supabase
          .from('vendor_applications')
          .update({
            business_name: data.business_profile.business_name,
            business_email: data.business_profile.business_email || data.email,
            business_phone: toStoredPhone(data.business_profile.business_phone || data.phone),
            business_address: data.business_profile.business_address || null,
            business_city: data.business_profile.business_city || null,
            business_country_code: data.business_profile.business_country_code || 'AE',
            business_description: data.business_profile.business_description || null,
            updated_at: new Date().toISOString()
          })
          .eq('user_id', id)

        if (appUpdateError) {
          console.error('Vendor application update error:', appUpdateError)
          return { error: 'Failed to update vendor application' }
        }
      } else {
        // Create new vendor application for existing user becoming vendor
        const { error: appCreateError } = await supabase
          .from('vendor_applications')
          .insert({
            user_id: id,
            business_name: data.business_profile.business_name,
            business_email: data.business_profile.business_email || data.email,
            business_phone: toStoredPhone(data.business_profile.business_phone || data.phone),
            business_address: data.business_profile.business_address || null,
            business_city: data.business_profile.business_city || null,
            business_country_code: data.business_profile.business_country_code || 'AE',
            business_description: data.business_profile.business_description || null,
            status: 'approved',
            reviewed_at: new Date().toISOString(),
            admin_notes: 'Converted to vendor by admin',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          })

        if (appCreateError) {
          console.error('Vendor application creation error:', appCreateError)
          return { error: 'Failed to create vendor application' }
        }
      }

    } else if (currentUser.role === 'vendor' && data.role !== 'vendor') {
      // User was a vendor but is changing to another role
      // Note: We don't delete vendor_applications as it serves as historical record
    }

    revalidatePath('/admin/users')
    revalidatePath(`/admin/users/${id}`)
    
    return { success: true }
  } catch (error) {
    console.error('Update user error:', error)
    return { error: 'An unexpected error occurred' }
  }
}