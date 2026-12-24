'use client';

import { useBusinessNotifications } from '@/lib/hooks/use-business-notifications';
import { BusinessNotificationPanel } from './notification-panel';

/** Rows fetched for the panel. Enough to fill Today and Earlier and the Unread tab. */
const PANEL_LIMIT = 10;

export function BusinessNotificationBell() {
  const { notifications, unreadCount, loading, markAsRead, markAllAsRead, deleteNotification } =
    useBusinessNotifications(PANEL_LIMIT);

  return (
    <BusinessNotificationPanel
      notifications={notifications}
      unreadCount={unreadCount}
      loading={loading}
      markAsRead={markAsRead}
      markAllAsRead={() => markAllAsRead()}
      deleteNotification={deleteNotification}
    />
  );
}
