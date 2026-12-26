/** @jest-environment jsdom */

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { formatSignedMcap } = require('@/components/earnings/EarningsShared');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ComparePairPicker } = require('@/components/ComparePairPicker');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { TrancheCalculatorWidget } = require('@/components/tradingIdeas/TrancheCalculatorWidget');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { FinancialStatementsTable } = require('@/components/company/analysis/FinancialStatementsTable');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { formatHeroCompanyName } = require('@/components/company/analysis/sections/AnalysisHero');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { CompareRadarChart } = require('@/components/compare/CompareRadarChart');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { CompareFundamentalsCharts } = require('@/components/compare/CompareFundamentalsCharts');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ComparePaletteProvider } = require('@/components/compare/ComparePaletteContext');

function setInputValue(input: HTMLInputElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  nativeSetter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function makeTradingIdeaItem() {
  const levels = [
    {
      trancheNumber: 1 as const,
      weightPct: 28,
      labelSk: 'Tranche 1',
      triggerConditionSk: 'First pullback',
      masterTriggerPrice: 180.0,
      masterDropFromCurrentPct: -2.7,
      slaveEntryPrice: 180.129,
      slaveDropFromCurrentPct: -2.7,
      allocatedCapitalUsd: 2800,
    },
    {
      trancheNumber: 2 as const,
      weightPct: 28,
      labelSk: 'Tranche 2',
      triggerConditionSk: 'Mid support',
      masterTriggerPrice: 160.0,
      masterDropFromCurrentPct: -13.5,
      slaveEntryPrice: 160.554,
      slaveDropFromCurrentPct: -13.5,
      allocatedCapitalUsd: 2800,
    },
    {
      trancheNumber: 3 as const,
      weightPct: 44,
      labelSk: 'Tranche 3',
      triggerConditionSk: '200W SMA touch',
      masterTriggerPrice: 140.0,
      masterDropFromCurrentPct: -24.3,
      slaveEntryPrice: 140.004,
      slaveDropFromCurrentPct: -24.3,
      allocatedCapitalUsd: 4400,
    },
  ];
  const plan = {
    instrumentSymbol: 'NVDA',
    currentInstrumentPrice: 185.0,
    suggestedTargetPrice: 230.123456,
    levels,
  };
  return {
    id: 'idea-nvda',
    pair: {
      masterSymbol: 'NVDA',
      slaveSymbol: null,
      leverage: 1,
    },
    masterQuote: { price: 185.0 },
    slaveQuote: null,
    semafor: { activeWave: 1 },
    tranchePlanMaster: plan,
    tranchePlanSlave: plan,
  };
}

describe('Full-app FE audit regression tests', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    mockPush.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  describe('formatSignedMcap', () => {
    it('formats K, M, B, T deltas cleanly without raw 6-digit integers', () => {
      expect(formatSignedMcap(785_288)).toBe('+$785K');
      expect(formatSignedMcap(-450_000)).toBe('-$450K');
      expect(formatSignedMcap(25_400_000)).toBe('+$25M');
      expect(formatSignedMcap(-1_250_000_000)).toBe('-$1.25B');
      expect(formatSignedMcap(1_500_000_000_000)).toBe('+$1.50T');
      expect(formatSignedMcap(420)).toBe('+$420');
      expect(formatSignedMcap(null)).toBe('');
    });
  });

  describe('ComparePairPicker', () => {
    it('navigates to alphabetically canonical /compare/a-vs-b URL and strips $', () => {
      act(() => {
        root.render(React.createElement(ComparePairPicker, { symbolA: 'AAPL', symbolB: 'MSFT' }));
      });

      const inputA = container.querySelector('#compare-ticker-a') as HTMLInputElement;
      const inputB = container.querySelector('#compare-ticker-b') as HTMLInputElement;
      const form = container.querySelector('form') as HTMLFormElement;

      act(() => {
        setInputValue(inputA, '$NVDA');
        setInputValue(inputB, 'AVGO');
      });

      act(() => {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });

      expect(mockPush).toHaveBeenCalledWith('/compare/avgo-vs-nvda');
    });

    it('disables submit when both tickers are identical', () => {
      act(() => {
        root.render(React.createElement(ComparePairPicker, { symbolA: 'NVDA', symbolB: 'NVDA' }));
      });
      const btn = container.querySelector('button[type="submit"]') as HTMLButtonElement;
      expect(btn.disabled).toBe(true);
    });
  });

  describe('TrancheCalculatorWidget', () => {
    it('allows clearing/typing a new budget without snapping mid-keystroke and rounds model prices to 2 decimals', () => {
      act(() => {
        root.render(
          React.createElement(TrancheCalculatorWidget, {
            item: makeTradingIdeaItem(),
            defaultCapitalUsd: 10000,
          })
        );
      });

      const budgetInput = container.querySelector('#tranche-capital-usd') as HTMLInputElement;
      const targetInput = container.querySelector('#tranche-target-price') as HTMLInputElement;
      expect(budgetInput).not.toBeNull();
      expect(budgetInput.value).toBe('10000');
      expect(targetInput.value).toBe('230.12');

      // Typing "2" (below min 100) must NOT snap back to 100 mid-typing
      act(() => {
        setInputValue(budgetInput, '2');
      });
      expect(budgetInput.value).toBe('2');

      // Completing "20000" commits cleanly and displays $20,000.00
      act(() => {
        setInputValue(budgetInput, '20000');
      });
      expect(budgetInput.value).toBe('20000');
      expect(container.textContent).toContain('Budget: $5,600');
      expect(container.textContent).toContain('Budget: $8,800');
      expect(container.textContent).toContain('$5,458.70');
      expect(container.textContent).toContain('$8,680.00');
    });
  });

  describe('FinancialStatementsTable quarterly Balance Sheet', () => {
    it('maps FY year-end snapshots to Q4 in quarterly mode without duplicating explicit Q4', () => {
      const statements = [
        // FY25 annual (should appear as Q4 2025 in quarterly balance sheet)
        {
          period: 'FY',
          fiscalPeriod: 'FY',
          fiscalYear: 2025,
          endDate: '2025-01-26',
          revenue: 130_500_000_000,
          totalAssets: 111_601_000_000,
          cashAndEquivalents: 43_210_000_000,
          totalDebt: 10_270_000_000,
        },
        // Q3 FY26
        {
          period: 'Q3',
          fiscalPeriod: 'Q3',
          fiscalYear: 2026,
          endDate: '2025-10-26',
          revenue: 35_000_000_000,
          totalAssets: 140_000_000_000,
          cashAndEquivalents: 50_000_000_000,
          totalDebt: 10_000_000_000,
        },
        // FY26 annual AND explicit Q4 FY26 (should NOT duplicate Q4 2026)
        {
          period: 'Q4',
          fiscalPeriod: 'Q4',
          fiscalYear: 2026,
          endDate: '2026-01-25',
          revenue: 40_000_000_000,
          totalAssets: 155_000_000_000,
          cashAndEquivalents: 55_000_000_000,
          totalDebt: 9_800_000_000,
        },
        {
          period: 'FY',
          fiscalPeriod: 'FY',
          fiscalYear: 2026,
          endDate: '2026-01-25',
          revenue: 160_000_000_000,
          totalAssets: 155_000_000_000,
          cashAndEquivalents: 55_000_000_000,
          totalDebt: 9_800_000_000,
        },
      ];

      act(() => {
        root.render(
          React.createElement(FinancialStatementsTable, {
            statements,
            ticker: 'NVDA',
          })
        );
      });

      const buttons = Array.from(container.querySelectorAll('button'));
      const balanceBtn = buttons.find((b) => b.textContent?.trim() === 'Balance Sheet');
      const quarterlyBtn = buttons.find((b) => b.textContent?.trim() === 'Quarterly');
      expect(balanceBtn).toBeDefined();
      expect(quarterlyBtn).toBeDefined();

      act(() => {
        balanceBtn!.click();
        quarterlyBtn!.click();
      });

      const headerTexts = Array.from(container.querySelectorAll('thead th')).map((th) =>
        th.textContent?.replace(/\s+/g, ' ').trim()
      );
      expect(headerTexts.some((t) => t?.includes('Q4') && t?.includes('25'))).toBe(true);
      expect(headerTexts.filter((t) => t?.includes('Q4') && t?.includes('26')).length).toBe(1);
    });
  });

  describe('formatHeroCompanyName', () => {
    it('strips noisy SEC share-class suffixes while keeping clean legal company name', () => {
      expect(formatHeroCompanyName('Meta Platforms, Inc. Class A Common Stock')).toBe('Meta Platforms, Inc.');
      expect(formatHeroCompanyName('Alphabet Inc. Class C Capital Stock')).toBe('Alphabet Inc.');
      expect(formatHeroCompanyName('Apple Inc. Common Stock')).toBe('Apple Inc.');
      expect(formatHeroCompanyName('NVIDIA Corporation')).toBe('NVIDIA Corporation');
      expect(formatHeroCompanyName('British American Tobacco p.l.c. American Depositary Shares (each representing one Ordinary Share)')).toBe('British American Tobacco p.l.c.');
    });
  });

  describe('CompareRadarChart & CompareFundamentalsCharts', () => {
    beforeEach(() => {
      window.localStorage.clear();
    });

    it('defaults to Green & Orange, persists user color picks in localStorage, and overlays 6 axes including Moat', () => {
      act(() => {
        root.render(
          React.createElement(
            ComparePaletteProvider,
            null,
            React.createElement(CompareRadarChart, {
              symbolA: 'AMD',
              symbolB: 'NVDA',
              nameA: 'AMD',
              nameB: 'Nvidia',
              pillarsA: { valuation: 23, growth: 61, profitability: 66, health: 99, quality: 83, moat: 49 },
              pillarsB: { valuation: 84, growth: 83, profitability: 100, health: 99, quality: 58, moat: 96 },
            })
          )
        );
      });

      const paths = container.querySelectorAll('svg path');
      expect(paths.length).toBe(2);
      // Default colors: Green (#16a34a) for A, Orange (#ea580c) for B
      expect(paths[0]?.getAttribute('stroke')).toBe('#ea580c');
      expect(paths[1]?.getAttribute('stroke')).toBe('#16a34a');
      expect(container.textContent).toContain('6-Pillar Radar Overlay');
      expect(container.textContent).toContain('Moat');
      expect(container.textContent).toContain('NVDA +61');
      expect(container.textContent).toContain('AMD +25');

      // Open palette on AMD chip and pick Blue
      const amdChip = container.querySelector('button[aria-label*="Change color for AMD"]') as HTMLButtonElement;
      expect(amdChip).not.toBeNull();
      act(() => {
        amdChip.click();
      });
      const blueOpt = container.querySelector('button[aria-label="Set AMD color to Blue"]') as HTMLButtonElement;
      expect(blueOpt).not.toBeNull();
      act(() => {
        blueOpt.click();
      });
      expect(container.querySelectorAll('svg path')[1]?.getAttribute('stroke')).toBe('#2563eb');
      expect(window.localStorage.setItem).toHaveBeenCalledWith(
        'pmp_compare_colors_v1',
        JSON.stringify({ a: 'blue', b: 'orange' })
      );
    });

    it('renders 5-year revenue/FCF bars and switches series cleanly', () => {
      act(() => {
        root.render(
          React.createElement(CompareFundamentalsCharts, {
            symbolA: 'GOOGL',
            symbolB: 'MSFT',
            annualSeries: [
              { year: 2023, revA: 307e9, revB: 212e9, fcfA: 69e9, fcfB: 59e9, niA: 74e9, niB: 72e9 },
              { year: 2024, revA: 350e9, revB: 245e9, fcfA: 73e9, fcfB: 74e9, niA: 100e9, niB: 88e9 },
            ],
            marginBars: [
              { label: 'Gross Margin', valA: 58.2, valB: 69.8 },
              { label: 'ROIC', valA: 29.4, valB: 24.1 },
            ],
            revCagrA: 11.8,
            revCagrB: 14.2,
          })
        );
      });

      expect(container.textContent).toContain('$350B');
      expect(container.textContent).toContain('$245B');
      expect(container.textContent).toContain('Gross Margin');

      const fcfBtn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'FCF'
      );
      expect(fcfBtn).toBeDefined();
      act(() => {
        fcfBtn!.click();
      });
      expect(container.textContent).toContain('5-Year Free Cash Flow');
      expect(container.textContent).toContain('$73.0B');
    });
  });
});
