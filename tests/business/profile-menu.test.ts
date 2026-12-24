/**
 * The business portal's header profile menu. Pins the links each role gets, so
 * a restyle cannot drop one or show staff the owner-only pages.
 * Radix dropdown and avatar are swapped for inline elements because the real
 * ones portal or defer their content and render nothing on the server.
 */
import { jsx } from 'react/jsx-runtime';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

jest.mock('@/components/ui/dropdown-menu', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime');
  const pass = ({ children }: { children?: ReactNode }) => j('div', { children });
  const withRole =
    (role: string) =>
    ({ children, className }: { children?: ReactNode; className?: string }) =>
      j('div', { role, className, children });
  return {
    DropdownMenu: pass,
    DropdownMenuTrigger: pass,
    DropdownMenuContent: withRole('menu'),
    DropdownMenuItem: withRole('menuitem'),
    DropdownMenuSeparator: () => j('hr', {}),
  };
});

jest.mock('@/components/ui/avatar', () => {
  const { jsx: j } = jest.requireActual('react/jsx-runtime');
  return {
    Avatar: ({ children }: { children?: ReactNode }) => j('span', { children }),
    AvatarImage: ({ src }: { src?: string }) => j('img', { src, alt: '' }),
    AvatarFallback: ({ children }: { children?: ReactNode }) => j('span', { children }),
  };
});

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));

import { BusinessProfileMenu } from '@/components/business/header/profile-menu';

const render = (over: Record<string, unknown> = {}): string =>
  renderToStaticMarkup(
    jsx(BusinessProfileMenu, {
      personName: 'Sam Lee',
      email: 'sam@example.com',
      avatarUrl: null,
      businessLabel: 'Acme Hotels',
      role: 'owner',
      onLogout: () => {},
      ...over,
    })
  );

const items = (html: string): string[] =>
  Array.from(html.matchAll(/role="menuitem"[^>]*>(.*?)<\/div>/g)).map((m) => m[1].replace(/<[^>]+>/g, ''));

describe('BusinessProfileMenu', () => {
  it('shows the owner every business link', () => {
    expect(items(render())).toEqual([
      'Profile',
      'Wallet',
      'Account Settings',
      'Branding',
      'Custom Domain',
      'Log out',
    ]);
  });

  it.each(['staff', null, 'something-else'])('shows role %s only Profile and Log out', (role) => {
    const html = render({ role });
    expect(items(html)).toEqual(['Profile', 'Log out']);
    expect(html).toContain('biz-profile-menu__role">Staff<');
  });

  it('shows who is signed in, with initials and role', () => {
    const html = render();
    expect(html).toContain('biz-profile-menu__name">Sam Lee<');
    expect(html).toContain('biz-profile-menu__mail">sam@example.com<');
    expect(html).toContain('biz-profile-menu__role">Owner<');
    expect(html).toContain('>SL<');
    expect(html).toContain('biz-profile-menu__business">Acme Hotels<');
  });

  it('keeps the header button to an icon, with the names only in the menu', () => {
    const button = render().match(/<button.*?<\/button>/)?.[0] ?? '';
    expect(button).toContain('aria-label="Account menu"');
    expect(button).not.toContain('Sam Lee');
    expect(button).not.toContain('Acme Hotels');
  });

  it('uses the avatar when there is one', () => {
    expect(render({ avatarUrl: 'https://example.com/a.png' })).toContain('src="https://example.com/a.png"');
  });

  it('uses only business classes, never the admin menu ones', () => {
    expect(render()).not.toContain('hdr-');
  });
});
