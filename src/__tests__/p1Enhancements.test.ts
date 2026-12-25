import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getCuratedPeers } from '@/lib/seo/comparePairs';
import { FinancialStatementsTable } from '@/components/company/analysis/FinancialStatementsTable';
import { EarningsSection } from '@/components/company/analysis/sections/EarningsSection';
import type { FinancialStatement } from '@/components/company/analysis/types';

function makeStmt(overrides: Partial<FinancialStatement>): FinancialStatement {
  return {
    id: '1',
    symbol: 'AMZN',
    period: 'annual',
    endDate: '2025-12-31T00:00:00.000Z',
    fiscalYear: 2025,
    fiscalPeriod: 'FY',
    revenue: 700e9,
    netIncome: 70e9,
    ebit: 80e9,
    grossProfit: 350e9,
    operatingCashFlow: 120e9,
    capex: 80e9,
    totalDebt: 173e9,
    cashAndEquivalents: 114e9,
    sharesOutstanding: 10.8e9,
    sbc: 22e9,
    totalAssets: 818e9,
    totalLiabilities: null,
    totalEquity: 411e9,
    currentAssets: 229e9,
    currentLiabilities: 218e9,
    retainedEarnings: 250e9,
    interestExpense: 2.5e9,
    netPPE: 250e9,
    ...overrides,
  };
}

describe('P1 Enhancements — Curated Peers, Statements Table & Multi-Quarter Earnings', () => {
  it('returns real high-signal curated peers for AMZN (not DDS/OLLI)', () => {
    const peers = getCuratedPeers('AMZN');
    expect(peers).toContain('MSFT');
    expect(peers).toContain('GOOGL');
    expect(peers).toContain('WMT');
    expect(peers).toContain('SHOP');
    expect(peers).not.toContain('AMZN');
  });

  it('renders FinancialStatementsTable with Income Statement rows, CSV button and derived metrics', () => {
    const html = renderToStaticMarkup(
      React.createElement(FinancialStatementsTable, {
        ticker: 'AMZN',
        statements: [
          makeStmt({ fiscalYear: 2025, endDate: '2025-12-31T00:00:00.000Z', revenue: 700e9 }),
          makeStmt({ id: '2', fiscalYear: 2024, endDate: '2024-12-31T00:00:00.000Z', revenue: 600e9 }),
        ],
      }),
    );
    expect(html).toContain('Income Statement');
    expect(html).toContain('Balance Sheet');
    expect(html).toContain('Cash Flow');
    expect(html).toContain('FY25');
    expect(html).toContain('FY24');
    expect(html).toContain('$700.00B');
    expect(html).toContain('CSV');
  });

  it('augments sparse EarningsCalendar history with quarterly SEC filings and renders Forward Outlook', () => {
    // DB stores cumulative YTD quarterly rows (Q1=3M, Q2=6M, Q3=9M);
    // EarningsSection de-cumulates them into standalone quarters (Q3 = 572B - 371B = 201.0B).
    const qStmts: FinancialStatement[] = [
      makeStmt({ id: 'q3', period: 'quarterly', fiscalYear: 2026, fiscalPeriod: 'Q3', endDate: '2026-09-30T00:00:00.000Z', revenue: 572e9, netIncome: 54e9 }),
      makeStmt({ id: 'q2', period: 'quarterly', fiscalYear: 2026, fiscalPeriod: 'Q2', endDate: '2026-06-30T00:00:00.000Z', revenue: 371e9, netIncome: 34e9 }),
      makeStmt({ id: 'q1', period: 'quarterly', fiscalYear: 2026, fiscalPeriod: 'Q1', endDate: '2026-03-31T00:00:00.000Z', revenue: 181e9, netIncome: 16e9 }),
    ];
    const html = renderToStaticMarkup(
      React.createElement(EarningsSection, {
        upcoming: [],
        recent: [],
        quarterlyStatements: qStmts,
        forwardOutlook: {
          forwardEps: 12.5,
          forwardPe: 20.3,
          forwardImpliedGrowth: 18.4,
          currentPrice: 254,
          recommendation: { strongBuy: 25, buy: 40, hold: 5, sell: 0, strongSell: 0, period: '2026-12' },
        },
      }),
    );
    expect(html).toContain('Fwd EPS (NTM)');
    expect(html).toContain('$12.50');
    expect(html).toContain('20.3×');
    expect(html).toContain('Analyst Consensus (70 analysts)');
    expect(html).toContain('SEC 10-Q');
    expect(html).toContain('$201.0B');
  });
});
