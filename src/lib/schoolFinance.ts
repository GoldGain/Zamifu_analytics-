export type FinanceType = 'income' | 'expenditure';
export type FinancePaymentMethod = 'cash' | 'mpesa' | 'bank' | 'cheque' | 'other';

export interface SchoolFinanceRecord {
  id: string;
  school_id: string;
  type: FinanceType;
  category: string;
  description: string;
  amount: number | string;
  date: string;
  payment_method: FinancePaymentMethod;
  created_by: string;
  created_at: string;
}

export const INCOME_SOURCES = ['Donations', 'Grants', 'Farm sales', 'Rent', 'Other'] as const;
export const EXPENDITURE_CATEGORIES = ['Utilities', 'Maintenance', 'Wages', 'Supplies', 'Transport', 'Other'] as const;
export const FINANCE_PAYMENT_METHODS: { value: FinancePaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'mpesa', label: 'M-Pesa' },
  { value: 'bank', label: 'Bank transfer' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'other', label: 'Other' },
];

export function formatFinanceMoney(value: number | string): string {
  return `KES ${Number(value || 0).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatFinanceDate(value: string): string {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  if (!year || !month || !day) return value;
  return new Date(year, month - 1, day).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function summarizeFinance(rows: SchoolFinanceRecord[]) {
  const totals = rows.reduce((acc, row) => {
    const amount = Number(row.amount) || 0;
    if (row.type === 'income') acc.income += amount;
    else acc.expenditure += amount;
    return acc;
  }, { income: 0, expenditure: 0 });
  return { ...totals, net: totals.income - totals.expenditure };
}

export function monthRange(month: string): { start: string; endExclusive: string } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return null;
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return null;
  const end = new Date(Date.UTC(year, monthNumber, 1));
  return { start: `${match[1]}-${match[2]}-01`, endExclusive: `${end.getUTCFullYear()}-${String(end.getUTCMonth() + 1).padStart(2, '0')}-01` };
}

export function periodLabel(start: string, end: string, name?: string | null): string {
  if (name) return name;
  return `${formatFinanceDate(start)} – ${formatFinanceDate(end)}`;
}
