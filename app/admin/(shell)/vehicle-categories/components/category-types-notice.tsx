import React from 'react'

interface CategoryTypesNoticeProps {
  typeCount: number | undefined
}

/**
 * The line in the category delete dialogs that says what happens to the
 * category's vehicle types: the database keeps them under "No category", and
 * vendors pick a type through its category, so they need a new one.
 */
export function CategoryTypesNotice({ typeCount }: CategoryTypesNoticeProps) {
  const count = typeCount ?? 0
  if (count <= 0) return null
  const one = count === 1
  return (
    <span className="block mt-2 font-medium text-foreground">
      {count} vehicle {one ? 'type' : 'types'} will be kept and moved to No category.{' '}
      Assign {one ? 'it' : 'them'} a new category so vendors can select {one ? 'it' : 'them'}.
    </span>
  )
}
