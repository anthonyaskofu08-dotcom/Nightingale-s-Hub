import { describe, expect, it } from 'vitest';
import { isBalancedJournal, summarizePostedLedger } from './ledgerMath';

describe('institution finance ledger calculations', () => {
  it('accepts balanced debit and credit lines despite decimal floating point representation', () => {
    expect(isBalancedJournal([{ debit: 0.1 + 0.2, credit: 0 }, { debit: 0, credit: 0.3 }])).toBe(true);
  });

  it('rejects unbalanced, one-sided, negative, non-finite and undersized journals', () => {
    expect(isBalancedJournal([{ debit: 10, credit: 0 }, { debit: 0, credit: 9 }])).toBe(false);
    expect(isBalancedJournal([{ debit: 10, credit: 0 }])).toBe(false);
    expect(isBalancedJournal([{ debit: -1, credit: 0 }, { debit: 0, credit: -1 }])).toBe(false);
    expect(isBalancedJournal([{ debit: Number.NaN, credit: 0 }, { debit: 0, credit: 0 }])).toBe(false);
  });

  it('calculates income, expenditure and designated cash accounts from posted lines', () => {
    expect(summarizePostedLedger([
      { accountType: 'income', debit: 0, credit: 100 },
      { accountType: 'expense', debit: 30, credit: 0 },
      { accountType: 'asset', cashEquivalent: true, debit: 70, credit: 0 },
      { accountType: 'asset', cashEquivalent: false, debit: 50, credit: 0 },
    ])).toEqual({ income: 100, expenditure: 30, cashAndBank: 70 });
  });
});
