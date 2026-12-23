/**
 * A tenant's logo and name on the sign-in pages of its own custom domain.
 *
 * SCOPE: Business module ONLY
 */

'use client';

import { useState } from 'react';
import Image from 'next/image';
import { cn } from '@/lib/utils';

/** What the sign-in pages show of a tenant. Absent on the platform's own domain. */
export interface AuthBrand {
  name: string;
  logoUrl: string | null;
}

/**
 * The white chip matches the portal sidebar: tenant logos are often dark ink on a
 * transparent background, unreadable on this dark panel. On phones the header has room
 * for the logo or the name, so the name only shows there when there is no logo.
 */
export function AuthTenantLogo({ name, logoUrl }: AuthBrand) {
  const [failed, setFailed] = useState(false);
  const showLogo = Boolean(logoUrl) && !failed;

  return (
    <div className="flex min-w-0 items-center gap-3">
      {showLogo && logoUrl && (
        <span className="inline-flex flex-shrink-0 items-center rounded-lg bg-white px-2 py-1">
          <Image
            src={logoUrl}
            alt={`${name} logo`}
            height={32}
            width={160}
            className="h-8 w-auto max-w-[160px] object-contain"
            unoptimized
            onError={() => setFailed(true)}
          />
        </span>
      )}
      <span className={cn(
          // Capped and wrapped: a long name on one line would push the phone form off screen.
          'luxury-text-accent line-clamp-2 max-w-[38vw] break-words text-lg leading-tight tracking-wider md:max-w-sm',
          showLogo && 'hidden md:block'
        )}>
        {name}
      </span>
    </div>
  );
}
