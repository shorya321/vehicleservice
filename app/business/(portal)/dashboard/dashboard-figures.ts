/**
 * Figures the dashboard works out on the server, so the browser renders exactly what the server
 * did. Both used to be computed in the browser component: the greeting from the machine's own
 * clock (UTC on Vercel) and the wallet graph from Math.random.
 * SCOPE: Business module ONLY.
 */
import { formatBookingTime } from '@/lib/business/utils/timezone';

/** Points on the wallet graph. */
const WALLET_TREND_POINTS = 7;

/** Morning before 12:00, afternoon before 17:00, evening after, in the operating timezone. */
export function dashboardGreeting(now: Date = new Date()): string {
  const hour = Number(formatBookingTime(now, 'H'));
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * The wallet's recent balances, oldest first, ending at the balance shown beside the graph.
 *
 * `newestFirst` is wallet_transactions.balance_after as read, newest first. Empty when there is
 * not enough history for a line, which the graph treats as "draw nothing".
 */
export function walletBalanceTrend(newestFirst: number[], current: number): number[] {
  const points = newestFirst.filter(Number.isFinite).reverse();
  if (points[points.length - 1] !== current) points.push(current);
  const recent = points.slice(-WALLET_TREND_POINTS);
  return recent.length >= 2 ? recent : [];
}
