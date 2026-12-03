# Moving from QuickBooks Online to Lazy Accounting

How a real small business (an S corp beauty service with payroll) moved two years of QuickBooks Online books into Lazy Accounting, and the tool that did it. No client data lives here, only the method.

## What you need

- A QuickBooks **Journal** report for the whole period, as JSON (Debit / Credit columns). Pulled through the QuickBooks Online API (`/reports/JournalReport`) or any connector that returns the native report.
- Your **Trial Balance** and **Profit & Loss by year** from QuickBooks, to check the result.
- A `category-map.json` (start from [`category-map.example.json`](category-map.example.json)).

## Steps

1. **Fix QuickBooks first.** Clear any "Action required" items (for 2026 W-2s: add a Treasury Tipped Occupation Code to every employee paid tips that year, e.g. `603` for barbers, hairstylists and cosmetologists).
2. **Export the Journal report** for the full date range.
3. **Write the map.**
   - `accounts`: every QuickBooks balance-sheet account. Bank, savings and card accounts map to real Lazy accounts. A/R, undeposited funds, A/P and every payroll liability / tax-holding account map to a few "(from QB)" clearing accounts.
   - `categories`: every QuickBooks P&L and equity account to a Lazy category. Add custom expense categories in `customExp` as `[name, Schedule C line]`.
   - `skip`: open bills you'd rather re-enter as Lazy bills (so paying them later doesn't double-count).
4. **Convert:**
   ```bash
   node migrations/quickbooks/qbo-to-lazy.js journal.json category-map.json > lazy-backup.json
   ```
   It prints any unmapped QuickBooks accounts and the ending balance of every Lazy account.
5. **Load it:** Lazy Accounting → Setup → **Restore backup** → pick `lazy-backup.json`.
6. **Bring the rest across:** customers, vendors, invoices (as paid, with paid dates), employees, past paychecks (gross, each withholding, employer taxes, net) and payroll-tax payments and filings already done, so the payroll tax calendar only shows what's truly left.
7. **Verify** (don't skip):
   - Each account balance = QuickBooks Trial Balance.
   - Net income per year = QuickBooks P&L per year. Any difference should be explainable (e.g. skipped open bills).
   - Gross wages per year = QuickBooks payroll totals.
8. **Keep QuickBooks until year-end payroll filings are accepted.** Lazy prepares 941, 940, DE 9, DE 9C and W-2 forms but you (or your tax pro) file and pay them. If QuickBooks Payroll files for you today, let it file Q4 and the W-2s before you cancel.

## How the conversion works

QuickBooks is double-entry; Lazy Accounting is single-entry (one account + one category per line). For each balanced journal entry:

- pick one **primary** balance-sheet line (a bank or card line if there is one);
- each P&L / equity line → a transaction on the primary account, `amount = -(debit - credit)`, mapped category;
- each other balance-sheet line → a pair of *Transfer between accounts* transactions.

That keeps every account balance and every category total identical to QuickBooks. A journal entry with no balance-sheet line at all (a reclass between two expense accounts) lands in a zero-balance "QB adjustments" account.

## Result on the real migration

| Check | QuickBooks | Lazy Accounting |
|---|---|---|
| Journal entries → transactions | 579 | 1,192 |
| Account balances | Trial Balance | match to the cent |
| 2025 net income | ✔ | match to the cent |
| 2026 net income | ✔ | match, except 2 open bills held as Lazy bills |
| 2026 gross wages | ✔ | match |
