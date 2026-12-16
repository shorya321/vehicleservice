'use client';

/**
 * Transaction Filters Component
 * Advanced filtering UI for transactions
 *
 * Design System: Clean shadcn with Gold Accent
 * SCOPE: Business module ONLY
 */

import { useEffect, useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/business/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormDatePicker } from '@/components/ui/form-date-picker';
import { parse, format } from 'date-fns';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/app/business/(portal)/components/ui/select';
import { Download, Filter, X, Search } from 'lucide-react';
import { getCurrencyOptions, type CurrencyCode } from '@/lib/utils/currency-converter';
import { cn } from '@/lib/utils';
import { MAX_SEARCH_LENGTH } from '@/lib/business/wallet/description-search';

interface TransactionFiltersProps {
  filters: {
    transaction_type?: string;
    start_date?: string;
    end_date?: string;
    min_amount?: number;
    max_amount?: number;
    currency?: string;
    search?: string;
  };
  onFilterChange: (filters: any) => void;
  onExport: () => void;
  defaultCurrency: CurrencyCode;
}

const SEARCH_PAUSE_MS = 300;

/** Named one by one: the page merges what it is given, so a missing key would keep its old value. */
const NO_FILTERS: TransactionFiltersProps['filters'] = {
  transaction_type: undefined,
  start_date: undefined,
  end_date: undefined,
  min_amount: undefined,
  max_amount: undefined,
  currency: undefined,
  search: undefined,
};

const hasFilter = (filters: TransactionFiltersProps['filters']): boolean =>
  Boolean(filters.transaction_type || filters.start_date || filters.end_date || filters.currency) ||
  filters.min_amount !== undefined ||
  filters.max_amount !== undefined;

export function TransactionFilters({
  filters,
  onFilterChange,
  onExport,
  defaultCurrency,
}: TransactionFiltersProps) {
  const [localFilters, setLocalFilters] = useState(filters);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(searchTimer.current), []);

  const handleApply = () => {
    clearTimeout(searchTimer.current);
    onFilterChange({ ...localFilters, search: localFilters.search?.trim() || undefined });
  };

  const handleReset = () => {
    clearTimeout(searchTimer.current);
    setLocalFilters(NO_FILTERS);
    onFilterChange(NO_FILTERS);
  };

  const handleSearchChange = (value: string) => {
    setLocalFilters({ ...localFilters, search: value || undefined });
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(
      () => onFilterChange({ search: value.trim() || undefined }),
      SEARCH_PAUSE_MS
    );
  };

  // Also while the list is still filtered: emptying the boxes has to be applied too.
  const hasActiveFilters = hasFilter(localFilters) || hasFilter(filters);
  const canClear = hasActiveFilters || Boolean(localFilters.search || filters.search);

  // Input styling with semantic colors
  const inputStyles = cn(
    'bg-muted border-border',
    'focus:border-primary focus:ring-primary/20',
    'text-foreground placeholder:text-muted-foreground'
  );

  const selectTriggerStyles = cn(
    'bg-muted border-border',
    'focus:border-primary focus:ring-primary/20',
    'text-foreground'
  );

  const selectContentStyles = 'bg-popover border-border';
  const selectItemStyles = 'text-foreground focus:bg-primary/10 focus:text-foreground';

  return (
    <Card className="bg-card border border-border rounded-xl shadow-sm">
      <CardHeader>
        <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Filter className="h-5 w-5 text-sky-600 dark:text-sky-400" />
            <CardTitle className="text-foreground">Filters</CardTitle>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={onExport}
              className="bg-primary/10 border-primary/30 text-primary hover:bg-primary/20 hover:border-primary/50"
            >
              <Download className="mr-2 h-4 w-4" />
              Export CSV
            </Button>
            {canClear && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleReset}
                className="text-muted-foreground"
              >
                <X className="mr-2 h-4 w-4" />
                Clear
              </Button>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Search Bar */}
        <div className="space-y-2">
          <Label htmlFor="search" className="text-foreground">Search Descriptions</Label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-primary" />
            <Input
              id="search"
              placeholder="Search transaction descriptions..."
              value={localFilters.search || ''}
              maxLength={MAX_SEARCH_LENGTH}
              onChange={(e) => handleSearchChange(e.target.value)}
              className={cn(inputStyles, 'pl-10')}
            />
          </div>
        </div>

        {/* Quick Filters Row */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {/* Transaction Type */}
          <div className="space-y-2">
            <Label htmlFor="type" className="text-foreground">Transaction Type</Label>
            <Select
              value={localFilters.transaction_type || 'all'}
              onValueChange={(value) =>
                setLocalFilters({
                  ...localFilters,
                  transaction_type: value === 'all' ? undefined : value,
                })
              }
            >
              <SelectTrigger id="type" className={selectTriggerStyles}>
                <SelectValue placeholder="All types" />
              </SelectTrigger>
              <SelectContent className={selectContentStyles}>
                <SelectItem value="all" className={selectItemStyles}>All Types</SelectItem>
                <SelectItem value="credit_added" className={selectItemStyles}>Credit Added</SelectItem>
                <SelectItem value="booking_deduction" className={selectItemStyles}>Booking Deduction</SelectItem>
                <SelectItem value="refund" className={selectItemStyles}>Refund</SelectItem>
                <SelectItem value="admin_adjustment" className={selectItemStyles}>Admin Adjustment</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Start Date */}
          <div className="space-y-2">
            <Label htmlFor="startDate" className="text-foreground">Start Date</Label>
            <FormDatePicker
              value={localFilters.start_date ? parse(localFilters.start_date, 'yyyy-MM-dd', new Date()) : undefined}
              onChange={(date) =>
                setLocalFilters({
                  ...localFilters,
                  start_date: date ? format(date, 'yyyy-MM-dd') : undefined,
                })
              }
              placeholder="Start date"
              className={inputStyles}
            />
          </div>

          {/* End Date */}
          <div className="space-y-2">
            <Label htmlFor="endDate" className="text-foreground">End Date</Label>
            <FormDatePicker
              value={localFilters.end_date ? parse(localFilters.end_date, 'yyyy-MM-dd', new Date()) : undefined}
              onChange={(date) =>
                setLocalFilters({
                  ...localFilters,
                  end_date: date ? format(date, 'yyyy-MM-dd') : undefined,
                })
              }
              placeholder="End date"
              className={inputStyles}
            />
          </div>

          {/* Currency */}
          <div className="space-y-2">
            <Label htmlFor="currency" className="text-foreground">Currency</Label>
            <Select
              value={localFilters.currency || 'all'}
              onValueChange={(value) =>
                setLocalFilters({
                  ...localFilters,
                  currency: value === 'all' ? undefined : value,
                })
              }
            >
              <SelectTrigger id="currency" className={selectTriggerStyles}>
                <SelectValue placeholder="All currencies" />
              </SelectTrigger>
              <SelectContent className={selectContentStyles}>
                <SelectItem value="all" className={selectItemStyles}>All Currencies</SelectItem>
                {getCurrencyOptions().map((option) => (
                  <SelectItem key={option.code} value={option.code} className={selectItemStyles}>
                    {option.code} - {option.name} ({option.symbol})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Advanced Filters Toggle */}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="w-full text-muted-foreground hover:text-primary hover:bg-primary/10"
        >
          {showAdvanced ? 'Hide' : 'Show'} Advanced Filters
        </Button>

        {/* Advanced Filters */}
        {showAdvanced && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-border">
            {/* Min Amount */}
            <div className="space-y-2">
              <Label htmlFor="minAmount" className="text-foreground">Minimum Amount</Label>
              <Input
                id="minAmount"
                type="number"
                step="0.01"
                placeholder="0.00"
                value={localFilters.min_amount || ''}
                onChange={(e) =>
                  setLocalFilters({
                    ...localFilters,
                    min_amount: e.target.value ? parseFloat(e.target.value) : undefined,
                  })
                }
                className={inputStyles}
              />
            </div>

            {/* Max Amount */}
            <div className="space-y-2">
              <Label htmlFor="maxAmount" className="text-foreground">Maximum Amount</Label>
              <Input
                id="maxAmount"
                type="number"
                step="0.01"
                placeholder="0.00"
                value={localFilters.max_amount || ''}
                onChange={(e) =>
                  setLocalFilters({
                    ...localFilters,
                    max_amount: e.target.value ? parseFloat(e.target.value) : undefined,
                  })
                }
                className={inputStyles}
              />
            </div>
          </div>
        )}

        {/* Apply Button */}
        {hasActiveFilters && (
          <Button
            onClick={handleApply}
            className="w-full hover:bg-primary/90"
          >
            Apply Filters
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
