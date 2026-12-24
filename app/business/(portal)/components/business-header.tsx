'use client';

/**
 * Business Portal Header Component
 * Clean header with gold accents using semantic CSS variables
 *
 * Design System: Clean shadcn with Gold Accent
 * Uses bg-card, text-foreground, text-primary for theme-aware colors
 */

import { useRouter } from 'next/navigation';
import { motion } from 'motion/react';
import { Menu, Search } from 'lucide-react';
import { BusinessCommandPalette } from './business-command-palette';
import { useCommandPalette } from '@/lib/business/command-palette/use-command-palette';
import { Button } from '@/components/business/ui/button';
import { toast } from 'sonner';
import { BusinessProfileMenu } from '@/components/business/header/profile-menu';
import { BusinessNotificationBell } from '@/components/business/notifications/notification-bell';
import { ThemeToggle } from '@/components/business/ui/theme-toggle';
import { useSidebar } from '@/components/business/sidebar-context';
import { useReducedMotion } from '@/lib/business/animation/hooks';
import { cn } from '@/lib/utils';

interface BusinessHeaderProps {
  // User info
  userEmail: string;
  contactPersonName: string | null;
  avatarUrl?: string | null;
  /** business_users.role of the signed-in member. */
  role?: string | null;

  // Branding props
  businessName: string;
  brandName?: string | null;
  logoUrl?: string | null;
}

export function BusinessHeader({
  userEmail,
  role,
  contactPersonName,
  avatarUrl,
  businessName,
  brandName,
}: BusinessHeaderProps) {
  const router = useRouter();
  const { isCollapsed, openMobile } = useSidebar();
  const prefersReducedMotion = useReducedMotion();
  const { isOpen: commandOpen, setIsOpen: setCommandOpen } = useCommandPalette();

  // Sidebar widths - match sidebar component (desktop only)
  const expandedWidth = 260;
  const collapsedWidth = 72;
  const currentWidth = isCollapsed ? collapsedWidth : expandedWidth;

  // Display values
  const displayName = brandName || businessName;
  const displayPersonName = contactPersonName || 'User';

  async function handleLogout() {
    try {
      const response = await fetch('/api/business/auth/logout', {
        method: 'POST',
      });

      if (!response.ok) {
        throw new Error('Logout failed');
      }

      toast.success('Logged out', {
        description: 'You have been successfully logged out.',
      });

      router.push('/business/login');
      router.refresh();
    } catch (error) {
      toast.error('Error', {
        description: 'Failed to log out. Please try again.',
      });
    }
  }

  return (
    <motion.header
      initial={false}
      animate={{ left: currentWidth }}
      transition={
        prefersReducedMotion
          ? { duration: 0 }
          : { type: 'spring', stiffness: 300, damping: 30 }
      }
      style={{ left: prefersReducedMotion ? currentWidth : undefined }}
      className={cn(
        'fixed top-0 right-0 z-30 flex h-14 items-center justify-between',
        'business-chrome-header backdrop-blur-sm',
        'border-b border-border',
        'shadow-sm',
        'px-4 md:px-6',
        'max-md:!left-0'
      )}
    >
      {/* Left side - Mobile menu toggle + Search */}
      <div className="relative z-10 flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          onClick={openMobile}
          className="md:hidden h-10 w-10 text-muted-foreground hover:text-primary hover:bg-primary/10"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </Button>

        {/* Command Palette Trigger */}
        <Button
          variant="ghost"
          onClick={() => setCommandOpen(true)}
          className="hidden sm:flex items-center gap-2 rounded-lg border border-border bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground hover:border-primary/30"
        >
          <Search className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Search...</span>
          <kbd className="ml-2 hidden md:inline rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium">
            ⌘K
          </kbd>
        </Button>
      </div>

      {/* Right side - Theme Toggle, Notifications and User Dropdown */}
      <div className="relative z-10 flex items-center gap-1">
        {/* Theme Toggle */}
        <ThemeToggle size="default" />

        {/* Notification Bell */}
        <BusinessNotificationBell />

        {/* Profile button and account menu */}
        <BusinessProfileMenu
          personName={displayPersonName}
          email={userEmail}
          avatarUrl={avatarUrl}
          businessLabel={displayName}
          role={role}
          onLogout={handleLogout}
        />
      </div>

      {/* Command Palette */}
      <BusinessCommandPalette open={commandOpen} onOpenChange={setCommandOpen} role={role} />
    </motion.header>
  );
}
