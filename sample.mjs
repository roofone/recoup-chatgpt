export const demoRecords = {
  async reports() {
    return [
      { name: 'Sample training trip', stage: 'Approved', draft: false, firstExpenseDate: '2026-11-12', lastExpenseDate: '2026-11-13', expenseCount: 3 },
      { name: 'Sample conference', stage: 'Claimed', draft: false, firstExpenseDate: '2026-12-02', lastExpenseDate: '2026-12-04', expenseCount: 4 },
      { name: 'Sample office supplies', stage: 'Paid', draft: false, firstExpenseDate: '2026-10-18', lastExpenseDate: '2026-10-18', expenseCount: 1 },
      { name: 'Sample January planning', stage: 'Incurred', draft: true, firstExpenseDate: '2027-01-06', lastExpenseDate: '2027-01-06', expenseCount: 1 },
    ];
  },
  async expenses() {
    return [
      { merchant: 'Example Hotel', serviceDate: '2026-12-02', expenseType: 'Hotel', reviewed: true, report: { id: 'example-report' }, originalAmountMinor: 21550, originalCurrency: 'USD' },
      { merchant: 'Sample Transit', serviceDate: '2026-12-02', expenseType: 'Rail', reviewed: false, report: null, originalAmountMinor: 1900, originalCurrency: 'GBP' },
      { merchant: 'Example Supplies', serviceDate: '2026-12-01', expenseType: 'Office supplies', reviewed: true, report: null, originalAmountMinor: 2670, originalCurrency: 'USD' },
    ];
  },
};
