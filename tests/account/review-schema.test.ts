/**
 * Customer review form schema (vendor audit 2026-12-04, #10c).
 *
 * The form asked for a "Review title" (required, 3+ characters) that was never saved: the
 * reviews table has no title column and createReview ignores it. Worse, Edit Review hides
 * the title field but the schema still required it, starting empty, so every edit failed
 * validation silently and the Update button appeared to do nothing. The title is gone.
 */

import { reviewSchema } from '@/app/account/schemas'

const BOOKING = '611030fe-54df-4d76-8ca6-9ac5f126d048'
const CONTENT = 'The driver was on time and the car was clean.'

describe('reviewSchema', () => {
  it('accepts what the Edit Review form sends (no title field is shown there)', () => {
    const result = reviewSchema.safeParse({ booking_id: BOOKING, rating: 4, content: CONTENT })
    expect(result.success).toBe(true)
  })

  it('accepts a new review without a title', () => {
    const result = reviewSchema.safeParse({ booking_id: BOOKING, rating: 5, content: CONTENT })
    expect(result.success).toBe(true)
  })

  it('does not carry a title the database never stores', () => {
    const result = reviewSchema.safeParse({ booking_id: BOOKING, rating: 5, content: CONTENT, title: 'Great' })
    expect(result.success).toBe(true)
    expect(result.success && 'title' in result.data).toBe(false)
  })

  it.each([
    ['no rating', { booking_id: BOOKING, rating: 0, content: CONTENT }],
    ['rating above 5', { booking_id: BOOKING, rating: 6, content: CONTENT }],
    ['review under 10 characters', { booking_id: BOOKING, rating: 5, content: 'Too short' }],
    ['review over 2000 characters', { booking_id: BOOKING, rating: 5, content: 'x'.repeat(2001) }],
    ['no trip selected', { booking_id: '', rating: 5, content: CONTENT }],
  ])('still refuses %s', (_label, input) => {
    expect(reviewSchema.safeParse(input).success).toBe(false)
  })
})
