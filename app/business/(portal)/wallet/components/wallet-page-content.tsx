'use client';

/**
 * Wallet Page Content - Client Wrapper
 * Orchestrates animations and client-side interactions for wallet page
 *
 * Design System: Clean shadcn with Gold Accent
 * SCOPE: Business module ONLY
 */

import { useState, type ComponentProps } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import { ArrowRight, CreditCard, Loader2, ExternalLink, Wallet, Activity } from 'lucide-react';
import { FadeIn } from '@/components/business/motion/fade-in';
import { HeroStatCard } from '@/components/business/ui';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/business/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageHeader, PageContainer } from '@/components/business/layout';
import { TransactionHistory } from './transaction-history';
import { PaymentMethodsList } from './payment-methods-list';
import { StatementDownloadDialog } from './statement-download-dialog';
import { CheckoutSuccessHandler } from './checkout-success-handler';
import { WalletRechargeModal } from './wallet-recharge-modal';
import {
  BUSINESS_BASE_CURRENCY,
  convertFromAed,
} from '@/lib/business/wallet-operations';
import type { StatementMonth } from '@/lib/business/wallet/statement-months';
import type { ExchangeRatesMap } from '@/lib/currency/types';
import { staggerContainer, staggerItem } from '@/lib/business/animation/variants';
import { useReducedMotion } from '@/lib/business/animation/hooks';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  formatCurrency,
  type CurrencyCode,
} from '@/lib/utils/currency-converter';
import { WALLET_TOPUP_MAX_AED, WALLET_TOPUP_MIN_AED } from '@/lib/business/wallet/topup-limits';

interface WalletTransaction {
  id: string;
  amount: number;
  currency: string | null;
  transaction_type: string;
  description: string | null;
  reference_id: string | null;
  created_at: string;
  balance_after: number;
}

interface WalletQuickStatsData {
  paymentMethodsCount: number;
  monthlyTransactionCount: number;
}

interface WalletPageContentProps {
  /** Stored balance, always denominated in AED. */
  walletBalance: number;
  businessAccountId: string;
  /** Currency the business prefers to read balances in. Display only. */
  displayCurrency: CurrencyCode;
  /** AED-based rates map, loaded server-side. */
  exchangeRates: ExchangeRatesMap;
  paymentElementEnabled: boolean;
  transactions: WalletTransaction[];
  totalTransactions: number | null;
  quickStats?: WalletQuickStatsData;
  /** Months a statement can be downloaded for. Empty before the first transaction. */
  statementMonths: StatementMonth[];
  /**
   * Staff can see the balance but not top it up - the top-up routes are
   * owner-only, so showing them the button would only produce a 403.
   */
  canTopUp?: boolean;
}

export function WalletPageContent({
  walletBalance,
  businessAccountId,
  displayCurrency,
  exchangeRates,
  paymentElementEnabled,
  transactions,
  totalTransactions,
  quickStats,
  statementMonths,
  canTopUp = true,
}: WalletPageContentProps) {
  const prefersReducedMotion = useReducedMotion();

  // Add Credits Dialog State
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [amount, setAmount] = useState<string>('100');
  const [isLoading, setIsLoading] = useState(false);
  const [selectedFlow, setSelectedFlow] = useState<'embedded' | 'redirect'>(
    paymentElementEnabled ? 'embedded' : 'redirect'
  );

  // The recharge flow is denominated in AED because Stripe is always charged in AED.
  // Never label these inputs with displayCurrency: the user would type 50 meaning EUR 50
  // and be billed AED 50.
  const rechargeCurrency = BUSINESS_BASE_CURRENCY as CurrencyCode;
  const minAmount = WALLET_TOPUP_MIN_AED;
  const maxAmount = WALLET_TOPUP_MAX_AED;
  const currencyLabel = rechargeCurrency;

  // Balance is converted for display only; the AED figure is shown alongside.
  const displayBalance = convertFromAed(walletBalance, displayCurrency, exchangeRates);
  const showAedReference = displayCurrency !== BUSINESS_BASE_CURRENCY;

  // Handle Payment Element (embedded) flow
  async function handlePaymentElementRecharge() {
    const numAmount = parseFloat(amount);

    if (isNaN(numAmount) || numAmount < minAmount || numAmount > maxAmount) {
      toast.error('Invalid amount', {
        description: `Please enter an amount between ${formatCurrency(minAmount, rechargeCurrency)} and ${formatCurrency(maxAmount, rechargeCurrency)}`,
      });
      return;
    }

    setIsDialogOpen(false);
    setIsPaymentModalOpen(true);
  }

  // Handle Stripe Checkout (redirect) flow
  async function handleCheckoutRecharge() {
    const numAmount = parseFloat(amount);

    if (isNaN(numAmount) || numAmount < minAmount || numAmount > maxAmount) {
      toast.error('Invalid amount', {
        description: `Please enter an amount between ${formatCurrency(minAmount, rechargeCurrency)} and ${formatCurrency(maxAmount, rechargeCurrency)}`,
      });
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch('/api/business/wallet/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: numAmount,
          currency: rechargeCurrency,
          // Tenants reach this portal on their own subdomain or custom domain, and the
          // Supabase session cookie is host-only. The server cannot read the real host
          // reliably across the split Coolify/Vercel deployment, so tell it where this
          // browser actually is; it validates the value against this business's own
          // domains before handing it to Stripe as the return URL.
          origin: window.location.origin,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Failed to create checkout session');
      }

      // Redirect to Stripe Checkout
      if (result.data?.url) {
        window.location.href = result.data.url;
      } else {
        throw new Error('No checkout URL received');
      }
    } catch (error) {
      toast.error('Error', {
        description: error instanceof Error ? error.message : 'Failed to process request',
      });
      setIsLoading(false);
    }
  }

  function handleRecharge() {
    if (selectedFlow === 'embedded') {
      handlePaymentElementRecharge();
    } else {
      handleCheckoutRecharge();
    }
  }

  function handlePaymentSuccess() {
    setIsPaymentModalOpen(false);
    // The recharge modal confirms the credit and owns the toast.
  }

  function handleAddCreditsClick() {
    setIsDialogOpen(true);
  }

  return (
    <>
      {/* Handle Checkout Success */}
      <CheckoutSuccessHandler />

      <PageContainer>
        {/* Page Header */}
        <PageHeader
          title="Wallet"
          description="Manage your prepaid credits and view transactions"
          actions={
            statementMonths.length > 0 && <StatementDownloadDialog months={statementMonths} />
          }
        />

        {/* Stats Row - Matching Bookings Page Pattern */}
        <motion.div
          variants={prefersReducedMotion ? undefined : staggerContainer}
          initial="hidden"
          animate="visible"
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          <motion.div key="wallet-balance" variants={prefersReducedMotion ? undefined : staggerItem} className="h-full">
            <HeroStatCard
              title="Wallet Balance"
              value={displayBalance}
              format="currency"
              currency={`${displayCurrency} `}
              subtitle={
                showAedReference
                  ? `${formatCurrency(walletBalance, BUSINESS_BASE_CURRENCY)} · converted at current rates`
                  : 'Available for bookings'
              }
              icon={<Wallet className="h-5 w-5" />}
              {...(canTopUp
                ? { actionLabel: 'Add Credits', onAction: handleAddCreditsClick }
                : {})}
            />
          </motion.div>
          <motion.div key="payment-methods" variants={prefersReducedMotion ? undefined : staggerItem} className="h-full">
            <HeroStatCard
              title="Payment Methods"
              value={quickStats?.paymentMethodsCount ?? 0}
              subtitle="Saved cards"
              icon={<CreditCard className="h-5 w-5" />}
              variant="info"
            />
          </motion.div>
          <motion.div key="monthly-transactions" variants={prefersReducedMotion ? undefined : staggerItem} className="h-full">
            <HeroStatCard
              title="This Month"
              value={quickStats?.monthlyTransactionCount ?? 0}
              subtitle="Transactions"
              icon={<Activity className="h-5 w-5" />}
              variant="default"
            />
          </motion.div>
        </motion.div>

        {/* Payment Methods */}
        {paymentElementEnabled && (
          <FadeIn delay={0.3}>
            <PaymentMethodsList />
          </FadeIn>
        )}

        {/* Recent Transactions */}
        <FadeIn delay={0.5}>
          <Card className="bg-card border border-border rounded-xl shadow-sm">
            <CardHeader className="p-5 border-b border-border flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  RECENT TRANSACTIONS
                </CardTitle>
                <p className="text-sm text-muted-foreground mt-1">
                  {totalTransactions && totalTransactions > 8
                    ? `Showing 8 most recent of ${totalTransactions} total`
                    : 'View your recent wallet activity'}
                </p>
              </div>
              {totalTransactions && totalTransactions > 8 && (
                <Button
                  variant="ghost"
                  size="sm"
                  asChild
                  className="text-primary hover:text-foreground hover:bg-muted px-3 py-1.5 font-medium"
                >
                  <Link href="/business/wallet/transactions">
                    VIEW ALL
                    <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                  </Link>
                </Button>
              )}
            </CardHeader>
            <CardContent className="p-0">
              {/* Type-only: transaction_type is text in the database and one of these four in practice. */}
              <TransactionHistory transactions={transactions as ComponentProps<typeof TransactionHistory>['transactions']} />
            </CardContent>
          </Card>
        </FadeIn>
      </PageContainer>

      {/* Add Credits Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-[500px] bg-card border-border rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-foreground text-xl font-semibold">
              Add Credits to Wallet
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Enter the amount you want to add to your wallet. Minimum{' '}
              {formatCurrency(minAmount, rechargeCurrency)}, maximum {formatCurrency(maxAmount, rechargeCurrency)}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5 py-4">
            {/* Payment Flow Selection (only if Payment Element is enabled) */}
            {paymentElementEnabled && (
              <Tabs
                value={selectedFlow}
                onValueChange={(v) => setSelectedFlow(v as 'embedded' | 'redirect')}
              >
                <TabsList className="grid w-full grid-cols-2 gap-2 p-1 bg-muted rounded-lg">
                  <TabsTrigger
                    value="embedded"
                    className="data-[state=active]:bg-primary/20 data-[state=active]:text-primary data-[state=inactive]:text-muted-foreground rounded-lg"
                  >
                    <CreditCard className="mr-2 h-4 w-4" />
                    Instant Payment
                  </TabsTrigger>
                  <TabsTrigger
                    value="redirect"
                    className="data-[state=active]:bg-primary/20 data-[state=active]:text-primary data-[state=inactive]:text-muted-foreground rounded-lg"
                  >
                    <ExternalLink className="mr-2 h-4 w-4" />
                    Checkout Page
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="embedded">
                  <p className="text-sm text-muted-foreground mt-3">
                    Pay directly on this page with saved payment methods or add a new one.
                  </p>
                </TabsContent>
                <TabsContent value="redirect">
                  <p className="text-sm text-muted-foreground mt-3">
                    You&apos;ll be redirected to Stripe&apos;s secure checkout page to complete payment.
                  </p>
                </TabsContent>
              </Tabs>
            )}

            {/* Amount Input */}
            <div className="space-y-2">
              <Label htmlFor="amount" className="text-foreground text-sm font-medium">
                Amount ({rechargeCurrency})
              </Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                  {currencyLabel}
                </span>
                <Input
                  id="amount"
                  type="number"
                  min={minAmount}
                  max={maxAmount}
                  step={rechargeCurrency === 'JPY' ? '100' : '10'}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={minAmount.toString()}
                  disabled={isLoading}
                  className="pl-14 bg-muted border-border text-foreground focus:border-primary focus:ring-2 focus:ring-primary/20 placeholder:text-muted-foreground"
                />
              </div>
              <p className="text-sm text-muted-foreground">
                You will be charged:{' '}
                <span className="text-primary font-semibold">
                  {formatCurrency(parseFloat(amount) || 0, rechargeCurrency)}
                </span>
              </p>
            </div>

            {/* Quick Amount Buttons */}
            <div className="flex gap-2">
              {[50, 100, 250, 500].map((quickAmount) => (
                <button
                  key={quickAmount}
                  type="button"
                  onClick={() => setAmount(quickAmount.toString())}
                  disabled={isLoading}
                  className={cn(
                    'flex-1 h-9 rounded-lg border text-sm transition-all duration-200',
                    parseFloat(amount) === quickAmount
                      ? 'border-primary bg-primary/10 text-primary font-medium'
                      : 'border-border text-muted-foreground hover:text-primary hover:border-primary/30 hover:bg-primary/5'
                  )}
                >
                  {currencyLabel} {quickAmount}
                </button>
              ))}
            </div>

            {/* Action Button */}
            <Button
              onClick={handleRecharge}
              disabled={isLoading}
              className="w-full h-11 hover:bg-primary/90 disabled:opacity-50"
            >
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Processing...
                </>
              ) : selectedFlow === 'embedded' ? (
                <>
                  <CreditCard className="mr-2 h-4 w-4" />
                  Continue to Payment
                </>
              ) : (
                <>
                  <ExternalLink className="mr-2 h-4 w-4" />
                  Proceed to Checkout
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Wallet Recharge Modal - Shows saved cards OR payment element */}
      {paymentElementEnabled && (
        <WalletRechargeModal
          open={isPaymentModalOpen}
          onOpenChange={setIsPaymentModalOpen}
          amount={parseFloat(amount) || 0}
          currency={rechargeCurrency}
          onSuccess={handlePaymentSuccess}
        />
      )}
    </>
  );
}
