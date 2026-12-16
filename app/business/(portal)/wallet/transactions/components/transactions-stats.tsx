'use client';

/**
 * Transactions Statistics Component
 * Displays comprehensive transaction statistics
 *
 * Design System: Clean shadcn with Gold Accent
 * SCOPE: Business module ONLY
 */

import { useState, useEffect, useCallback } from 'react';
import { motion } from 'motion/react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/business/ui/button';
import { Loader2, TrendingUp, TrendingDown, Banknote, Activity, X } from 'lucide-react';
import { toast } from 'sonner';
import { convertForDisplay, formatCurrency } from '@/lib/business/wallet-operations';
import type { ExchangeRatesMap } from '@/lib/currency/types';
import { cn } from '@/lib/utils';
import { useReducedMotion } from '@/lib/business/animation/hooks';

interface TransactionsStatsProps {
  businessAccountId: string;
  filters: any;
  /** Currency the business prefers to read amounts in. Display only. */
  displayCurrency: string;
  /** AED-based rates map, loaded server-side. */
  exchangeRates: ExchangeRatesMap;
  onClose: () => void;
}

interface Statistics {
  total_transactions: number;
  total_credits: number;
  total_debits: number;
  net_amount: number;
  average_transaction: number;
  largest_credit: number;
  largest_debit: number;
  by_type?: Record<string, { count: number; total_amount: number }>;
  by_currency?: Record<string, { count: number; total_amount: number }>;
}

export function TransactionsStats({
  businessAccountId,
  filters,
  displayCurrency,
  exchangeRates,
  onClose,
}: TransactionsStatsProps) {
  const [isLoading, setIsLoading] = useState(true);
  const [statistics, setStatistics] = useState<Statistics | null>(null);
  const prefersReducedMotion = useReducedMotion();
  // Read one by one: the statistics ignore the search text and the page, so those must not reload them.
  const { start_date, end_date, transaction_type, min_amount, max_amount, currency: currencyFilter } = filters;

  const loadStatistics = useCallback(async (signal: AbortSignal) => {
    try {
      setIsLoading(true);

      // Build query params
      const params = new URLSearchParams();

      if (start_date) params.set('start_date', start_date);
      if (end_date) params.set('end_date', end_date);
      if (transaction_type) params.set('transaction_types', transaction_type);
      if (min_amount !== undefined) params.set('min_amount', String(min_amount));
      if (max_amount !== undefined) params.set('max_amount', String(max_amount));
      if (currencyFilter) params.set('currency', currencyFilter);

      const response = await fetch(`/api/business/wallet/transactions/stats?${params.toString()}`, { signal });
      const result = await response.json();
      if (signal.aborted) return;

      if (!response.ok) {
        throw new Error(result.error || 'Failed to load statistics');
      }

      // Unwrap the { data } wrapper from apiSuccess()
      setStatistics(result.data.statistics);
    } catch (error) {
      if (signal.aborted) return;
      // Totals from the previous filters would be wrong under the new ones.
      setStatistics(null);
      console.error('Error loading statistics:', error);
      toast.error('Failed to load statistics');
    } finally {
      if (!signal.aborted) setIsLoading(false);
    }
  }, [start_date, end_date, transaction_type, min_amount, max_amount, currencyFilter]);

  // Newer filters drop the request before them, so a late answer cannot replace theirs.
  useEffect(() => {
    const controller = new AbortController();
    loadStatistics(controller.signal);
    return () => controller.abort();
  }, [loadStatistics]);

  // Later loads keep the card, dimmed, so the page below does not jump on every filter.
  if (isLoading && !statistics) {
    return (
      <Card className="bg-card border border-border rounded-xl shadow-sm">
        <CardContent className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </CardContent>
      </Card>
    );
  }

  if (!statistics) {
    return null;
  }

  // The stats API sums raw amounts across whatever currencies the rows carry. Converting a
  // mixed-currency total would be meaningless, so only convert when the data is
  // single-currency (the normal case). When it is mixed, fall back to the previous behaviour
  // and let the per-currency breakdown below tell the real story.
  const presentCurrencies = Object.keys(statistics.by_currency ?? {});
  const isMixedCurrency = presentCurrencies.length > 1;
  const sourceCurrency = filters.currency || presentCurrencies[0] || 'AED';

  const currency = isMixedCurrency ? sourceCurrency : displayCurrency;
  const toDisplay = (amount: number) =>
    isMixedCurrency ? amount : convertForDisplay(amount, sourceCurrency, displayCurrency, exchangeRates);

  return (
    <Card
      aria-busy={isLoading}
      className={cn('bg-card border border-border rounded-xl shadow-sm transition-opacity', isLoading && 'opacity-50')}
    >
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Transaction Statistics
            </CardTitle>
            <CardDescription className="text-muted-foreground">
              Overview of your wallet activity
              {(filters.start_date || filters.end_date) && ' for selected period'}
            </CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {/* Main Stats Row. Four across only where an amount in the millions still fits its box;
            tablets and the narrowest phones drop the icons for the same reason. */}
        <div className="grid grid-cols-1 md:grid-cols-2 min-[1440px]:grid-cols-4 gap-4">
          {/* Total Transactions - Gold */}
          <motion.div
            whileHover={prefersReducedMotion ? undefined : { y: -2 }}
            transition={{ duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }}
            className="rounded-xl bg-muted border border-border p-4 card-hover hover:shadow-md transition-all"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider">Total Transactions</p>
                <p className="text-xl sm:text-2xl md:text-lg lg:text-2xl min-[1440px]:text-xl font-bold text-primary">
                  {statistics.total_transactions}
                </p>
              </div>
              <motion.div
                whileHover={prefersReducedMotion ? undefined : { scale: 1.1 }}
                transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                className="h-10 w-10 shrink-0 rounded-xl bg-primary/10 hidden min-[360px]:flex md:hidden lg:flex items-center justify-center"
              >
                <Activity className="h-5 w-5 text-primary" />
              </motion.div>
            </div>
          </motion.div>

          {/* Total Credits - Green */}
          <motion.div
            whileHover={prefersReducedMotion ? undefined : { y: -2 }}
            transition={{ duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }}
            className="rounded-xl bg-muted border border-border p-4 card-hover hover:shadow-md transition-all"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider">Total Credits</p>
                <p className="text-xl sm:text-2xl md:text-lg lg:text-2xl min-[1440px]:text-xl font-bold text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(toDisplay(statistics.total_credits), currency)}
                </p>
              </div>
              <motion.div
                whileHover={prefersReducedMotion ? undefined : { scale: 1.1 }}
                transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                className="h-10 w-10 shrink-0 rounded-xl bg-emerald-500/10 hidden min-[360px]:flex md:hidden lg:flex items-center justify-center"
              >
                <TrendingUp className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              </motion.div>
            </div>
          </motion.div>

          {/* Total Debits - Red */}
          <motion.div
            whileHover={prefersReducedMotion ? undefined : { y: -2 }}
            transition={{ duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }}
            className="rounded-xl bg-muted border border-border p-4 card-hover hover:shadow-md transition-all"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider">Total Debits</p>
                <p className="text-xl sm:text-2xl md:text-lg lg:text-2xl min-[1440px]:text-xl font-bold text-red-600 dark:text-red-400">
                  {formatCurrency(toDisplay(statistics.total_debits), currency)}
                </p>
              </div>
              <motion.div
                whileHover={prefersReducedMotion ? undefined : { scale: 1.1 }}
                transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                className="h-10 w-10 shrink-0 rounded-xl bg-red-500/10 hidden min-[360px]:flex md:hidden lg:flex items-center justify-center"
              >
                <TrendingDown className="h-5 w-5 text-red-600 dark:text-red-400" />
              </motion.div>
            </div>
          </motion.div>

          {/* Net Amount */}
          <motion.div
            whileHover={prefersReducedMotion ? undefined : { y: -2 }}
            transition={{ duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }}
            className="rounded-xl bg-muted border border-border p-4 card-hover hover:shadow-md transition-all"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider">Net Amount</p>
                <p
                  className={cn(
                    'text-xl sm:text-2xl md:text-lg lg:text-2xl min-[1440px]:text-xl font-bold',
                    statistics.net_amount >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                  )}
                >
                  {formatCurrency(toDisplay(statistics.net_amount), currency)}
                </p>
              </div>
              <motion.div
                whileHover={prefersReducedMotion ? undefined : { scale: 1.1 }}
                transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                className="h-10 w-10 shrink-0 rounded-xl bg-sky-500/10 hidden min-[360px]:flex md:hidden lg:flex items-center justify-center"
              >
                <Banknote className="h-5 w-5 text-sky-600 dark:text-sky-400" />
              </motion.div>
            </div>
          </motion.div>
        </div>

        {/* Additional Stats Row. Left out on phones, like the breakdown by type: the whole card
            is taller than the screen there and would bury the filters and the list. */}
        <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-3 gap-4 mt-4">
          <motion.div
            whileHover={prefersReducedMotion ? undefined : { y: -2 }}
            transition={{ duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }}
            className="rounded-xl bg-muted border border-border p-4 card-hover hover:shadow-md transition-all"
          >
            <p className="text-xs text-muted-foreground uppercase tracking-wider">Average Transaction</p>
            <p className="text-xl font-bold text-foreground">
              {formatCurrency(toDisplay(statistics.average_transaction), currency)}
            </p>
          </motion.div>

          <motion.div
            whileHover={prefersReducedMotion ? undefined : { y: -2 }}
            transition={{ duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }}
            className="rounded-xl bg-muted border border-border p-4 card-hover hover:shadow-md transition-all"
          >
            <p className="text-xs text-muted-foreground uppercase tracking-wider">Largest Credit</p>
            <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {formatCurrency(toDisplay(statistics.largest_credit), currency)}
            </p>
          </motion.div>

          <motion.div
            whileHover={prefersReducedMotion ? undefined : { y: -2 }}
            transition={{ duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }}
            className="rounded-xl bg-muted border border-border p-4 card-hover hover:shadow-md transition-all"
          >
            <p className="text-xs text-muted-foreground uppercase tracking-wider">Largest Debit</p>
            <p className="text-xl font-bold text-red-600 dark:text-red-400">
              {formatCurrency(toDisplay(statistics.largest_debit), currency)}
            </p>
          </motion.div>
        </div>

        {/* Breakdown by Type */}
        {statistics.by_type && Object.keys(statistics.by_type).length > 0 && (
          <div className="mt-6 hidden md:block">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground mb-3">
              Breakdown by Type
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {Object.entries(statistics.by_type).map(([type, data]) => (
                <motion.div
                  key={type}
                  whileHover={prefersReducedMotion ? undefined : { y: -2 }}
                  transition={{ duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }}
                  className="rounded-xl bg-muted border border-border p-3 card-hover hover:shadow-md transition-all"
                >
                  <p className="text-xs text-muted-foreground capitalize">
                    {type.replace(/_/g, ' ')}
                  </p>
                  <p className="text-lg font-bold text-foreground">
                    {data.count}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {formatCurrency(toDisplay(data.total_amount), currency)}
                  </p>
                </motion.div>
              ))}
            </div>
          </div>
        )}

        {/* Breakdown by Currency */}
        {statistics.by_currency && Object.keys(statistics.by_currency).length > 1 && (
          <div className="mt-6">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground mb-3">
              Breakdown by Currency
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {Object.entries(statistics.by_currency).map(([curr, data]) => (
                <motion.div
                  key={curr}
                  whileHover={prefersReducedMotion ? undefined : { y: -2 }}
                  transition={{ duration: 0.3, ease: [0.25, 0.1, 0.25, 1] }}
                  className="rounded-xl bg-muted border border-border p-3 card-hover hover:shadow-md transition-all"
                >
                  <p className="text-xs text-muted-foreground">{curr}</p>
                  <p className="text-lg font-bold text-foreground">
                    {data.count} transactions
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {formatCurrency(data.total_amount, curr)}
                  </p>
                </motion.div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
