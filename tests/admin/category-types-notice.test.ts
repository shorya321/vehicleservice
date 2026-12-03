/**
 * The category delete dialogs never said a category had vehicle types, and the
 * delete used to destroy them. The database now keeps them under "No category";
 * this line tells the admin so before they confirm.
 */
import { jsx } from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { CategoryTypesNotice } from '@/app/admin/(shell)/vehicle-categories/components/category-types-notice'

const render = (typeCount: number | undefined) => renderToStaticMarkup(jsx(CategoryTypesNotice, { typeCount }))

describe('CategoryTypesNotice', () => {
  it.each([0, undefined])('renders nothing for %s vehicle types', (count) => {
    expect(render(count)).toBe('')
  })

  it('says one vehicle type is kept', () => {
    const html = render(1)
    expect(html).toContain('1 vehicle type will be kept and moved to No category.')
    expect(html).toContain('Assign it a new category so vendors can select it.')
  })

  it('says several vehicle types are kept', () => {
    const html = render(5)
    expect(html).toContain('5 vehicle types will be kept and moved to No category.')
    expect(html).toContain('Assign them a new category so vendors can select them.')
  })
})
