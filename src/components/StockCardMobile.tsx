'use client';

import React, { memo, useMemo } from 'react';
import { StockData } from '@/lib/types';
import { formatPrice, formatPercent, formatMarketCap, formatMarketCapDiff } from '@/lib/utils/format';
import CompanyLogo from './CompanyLogo';
import { getCompanyName } from '@/lib/companyNames';

interface StockCardMobileProps {
  stock: StockData;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  priority?: boolean;
  displayMode?: 'default' | 'capDiff' | 'cap';
  onClick?: () => void;
}

export const StockCardMobile = memo(({
  stock,
  isFavorite,
  onToggleFavorite,
  priority = false,
  displayMode = 'default',
  onClick
}: StockCardMobileProps) => {
  const formattedPrice = useMemo(() => formatPrice(stock.currentPrice), [stock.currentPrice]);
  const formattedPercentChange = useMemo(() => formatPercent(stock.percentChange), [stock.percentChange]);
  const companyName = useMemo(() => getCompanyName(stock.ticker), [stock.ticker]);
  const isPositive = stock.percentChange >= 0;
  const hasValidPrice = stock.currentPrice > 0;
  const capDiffIsPositive = (stock.marketCapDiff ?? 0) >= 0;
  const formattedCap = useMemo(() => formatMarketCap(stock.marketCap), [stock.marketCap]);
  const formattedCapDiff = useMemo(() => formatMarketCapDiff(stock.marketCapDiff), [stock.marketCapDiff]);

  return (
    <div
      className="px-3 py-2.5 active:bg-gray-50 dark:active:bg-gray-800 transition-colors border-b border-gray-100 dark:border-gray-800 last:border-b-0"
      role="row"
      aria-label={`Stock ${stock.ticker}`}
      style={{
        WebkitTapHighlightColor: 'transparent',
        touchAction: 'manipulation'
      }}
      onClick={onClick}
    >
      <div className="flex items-center justify-between gap-2 w-full">
        {/* Left: Logo + Ticker + Score Badge + Name */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <CompanyLogo
            ticker={stock.ticker}
            size={34}
            className="rounded-md shrink-0 bg-gray-100 dark:bg-gray-800"
            priority={priority}
          />
          <div className="flex flex-col min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-sm sm:text-base text-gray-900 dark:text-gray-100 leading-tight shrink-0">
                {stock.ticker}
              </span>
              {stock.overallScore != null && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 tabular-nums shrink-0" title="PMP Score">
                  {stock.overallScore}
                </span>
              )}
              {stock.earningsDays != null && stock.earningsDays <= 14 && (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 shrink-0">
                  Earn {stock.earningsDays === 0 ? 'today' : stock.earningsDays === 1 ? 'tmrw' : `${stock.earningsDays}d`}
                </span>
              )}
            </div>
            <span className="text-xs text-gray-500 dark:text-gray-400 truncate leading-tight">
              {companyName}
            </span>
          </div>
        </div>

        {/* Right: Data + Favorite */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            {/* Market Cap Column */}
            <div className="flex flex-col items-end min-w-[54px]">
              <span className="font-mono font-medium text-xs sm:text-sm text-gray-900 dark:text-gray-100 tabular-nums">
                {stock.marketCap ? formattedCap : '—'}
              </span>
              <div className={`px-1 py-0.5 rounded text-[10px] font-bold mt-0.5 tabular-nums
                ${capDiffIsPositive
                  ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                  : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'}`}
              >
                {stock.marketCapDiff != null ? formattedCapDiff : '—'}
              </div>
            </div>

            {/* Price Column */}
            <div className="flex flex-col items-end min-w-[58px]">
              <span className="font-mono font-medium text-xs sm:text-sm text-gray-900 dark:text-gray-100 tabular-nums">
                {hasValidPrice ? `$${formattedPrice}` : '—'}
              </span>
              <div className={`px-1 py-0.5 rounded text-[10px] font-bold mt-0.5 tabular-nums
                ${isPositive
                  ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                  : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'}`}
              >
                {formattedPercentChange}
              </div>
            </div>
          </div>

          {/* Favorite Button */}
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onToggleFavorite();
            }}
            className="w-8 h-8 flex items-center justify-center -mr-1 rounded-full active:bg-gray-100 dark:active:bg-gray-700 transition-colors focus:outline-none"
            aria-label={isFavorite ? `Remove ${stock.ticker} from favorites` : `Add ${stock.ticker} to favorites`}
          >
            <span className={`text-xl ${isFavorite ? 'text-yellow-500' : 'text-gray-300 dark:text-gray-600'}`}>
              {isFavorite ? '★' : '☆'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
});

StockCardMobile.displayName = 'StockCardMobile';
