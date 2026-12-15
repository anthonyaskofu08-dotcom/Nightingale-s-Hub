export type LedgerLineInput = { debit: number; credit: number };

const toCents = (amount: number) => Math.round((amount + Number.EPSILON) * 100);

export function isBalancedJournal(lines: LedgerLineInput[]): boolean {
  if (lines.length < 2 || lines.length > 100) return false;
  if (lines.some(({ debit, credit }) => !Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0 || (debit > 0) === (credit > 0))) return false;
  const debits = lines.reduce((sum, line) => sum + toCents(line.debit), 0);
  const credits = lines.reduce((sum, line) => sum + toCents(line.credit), 0);
  return debits > 0 && debits === credits;
}

export type PostedLedgerLine = LedgerLineInput & { accountType: 'asset'|'liability'|'equity'|'income'|'expense'; cashEquivalent?: boolean };
export function summarizePostedLedger(lines: PostedLedgerLine[]) {
  return lines.reduce((totals, line) => {
    if (line.accountType === 'income') totals.income += line.credit - line.debit;
    if (line.accountType === 'expense') totals.expenditure += line.debit - line.credit;
    if (line.accountType === 'asset' && line.cashEquivalent) totals.cashAndBank += line.debit - line.credit;
    return totals;
  }, { income: 0, expenditure: 0, cashAndBank: 0 });
}
