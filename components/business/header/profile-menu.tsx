'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Globe,
  LogOut,
  Palette,
  Settings,
  User,
  UserCircle,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { isOwnerRole } from '@/lib/business/roles';

interface MenuLink {
  href: string;
  label: string;
  icon: LucideIcon;
}

const PROFILE_LINK: MenuLink = { href: '/business/profile', label: 'Profile', icon: UserCircle };

/** Business-level destinations. Staff would just be redirected back to the dashboard. */
const OWNER_LINKS: MenuLink[] = [
  { href: '/business/wallet', label: 'Wallet', icon: Wallet },
  { href: '/business/settings', label: 'Account Settings', icon: Settings },
  { href: '/business/settings/branding', label: 'Branding', icon: Palette },
  { href: '/business/domain', label: 'Custom Domain', icon: Globe },
];

function getInitials(name: string): string {
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .substring(0, 2);
}

interface BusinessProfileMenuProps {
  personName: string;
  email: string;
  avatarUrl?: string | null;
  /** Brand or business name, shown under the person in the menu. */
  businessLabel: string;
  /** business_users.role of the signed-in member. */
  role?: string | null;
  onLogout: () => void;
}

/**
 * Business portal header profile button and its account menu. The menu has the
 * admin and vendor layout, but is a separate copy: colours follow the tenant's
 * brand, and the business module does not import from the other portals.
 */
export function BusinessProfileMenu({
  personName,
  email,
  avatarUrl,
  businessLabel,
  role,
  onLogout,
}: BusinessProfileMenuProps) {
  const router = useRouter();
  const isOwner = isOwnerRole(role);
  const initials = getInitials(personName);
  const links = isOwner ? [PROFILE_LINK, ...OWNER_LINKS] : [PROFILE_LINK];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="biz-profile-trigger" aria-label="Account menu">
          {avatarUrl ? (
            <Avatar className="h-[26px] w-[26px] rounded-[7px]">
              <AvatarImage src={avatarUrl} alt="" className="object-cover" />
              <AvatarFallback className="biz-profile-trigger__initials rounded-[7px]">{initials}</AvatarFallback>
            </Avatar>
          ) : (
            <User className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        sideOffset={10}
        collisionPadding={16}
        className="biz-profile-menu w-[272px] p-0"
      >
        <div className="biz-profile-menu__who">
          <Avatar className="h-10 w-10 shrink-0 rounded-[10px]">
            {avatarUrl && <AvatarImage src={avatarUrl} alt="" className="object-cover" />}
            <AvatarFallback className="biz-profile-menu__initials rounded-[10px]">{initials}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex flex-col gap-0.5">
            <span className="biz-profile-menu__name">{personName}</span>
            <span className="biz-profile-menu__business">{businessLabel}</span>
            <span className="biz-profile-menu__mail">{email}</span>
            <span className="biz-profile-menu__role">{isOwner ? 'Owner' : 'Staff'}</span>
          </div>
        </div>
        <DropdownMenuSeparator className="biz-profile-menu__sep" />
        <div className="biz-profile-menu__items">
          {links.map(({ href, label, icon: Icon }) => (
            <DropdownMenuItem key={href} onClick={() => router.push(href)} className="biz-profile-menu__item">
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </DropdownMenuItem>
          ))}
        </div>
        <DropdownMenuSeparator className="biz-profile-menu__sep" />
        <div className="biz-profile-menu__items">
          <DropdownMenuItem onClick={onLogout} className="biz-profile-menu__item biz-profile-menu__item--danger">
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Log out
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
