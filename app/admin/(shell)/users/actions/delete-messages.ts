/**
 * Refusals shared by single and bulk user delete. Kept out of the 'use server'
 * files, which may only export async functions.
 */

export const BUSINESS_CHECK_FAILED =
  "Could not check this user's business account. Nothing was deleted. Please try again."

export const DELETION_CHECK_FAILED =
  'Could not check what this user is still linked to. Nothing was deleted. Please try again.'
