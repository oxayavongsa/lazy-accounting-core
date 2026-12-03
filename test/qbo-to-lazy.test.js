import { test } from "node:test";
import assert from "node:assert/strict";
import { convert, balances } from "../migrations/quickbooks/qbo-to-lazy.js";

const map = {
  accounts: {
    Checking: { name: "Checking", type: "Checking" },
    "Accounts Receivable (A/R)": { name: "AR (from QB)", type: "Other" },
  },
  categories: { Services: "Services", Rent: "Rent" },
};

test("invoice + payment + expense keep QuickBooks balances", () => {
  const entries = [
    { date: "2026-01-02", type: "Invoice", name: "Client", lines: [
      { account: "Accounts Receivable (A/R)", amount: 100 }, { account: "Services", amount: -100 } ] },
    { date: "2026-01-05", type: "Payment", name: "Client", lines: [
      { account: "Checking", amount: 100 }, { account: "Accounts Receivable (A/R)", amount: -100 } ] },
    { date: "2026-01-06", type: "Expense", name: "Landlord", lines: [
      { account: "Checking", amount: -40 }, { account: "Rent", amount: 40 } ] },
  ];
  const { txns, unmapped } = convert(entries, map);
  assert.deepEqual(unmapped, []);
  assert.deepEqual(balances(txns), { "AR (from QB)": 0, Checking: 60 });
  const byCat = {};
  for (const t of txns) byCat[t.category] = (byCat[t.category] || 0) + t.amount;
  assert.equal(byCat.Services, 100);
  assert.equal(byCat.Rent, -40);
});
