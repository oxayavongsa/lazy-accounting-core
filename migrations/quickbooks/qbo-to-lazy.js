#!/usr/bin/env node
// QuickBooks Online -> Lazy Accounting converter.
//
// Reads a QuickBooks "Journal" report (JSON, Debit/Credit columns) and writes a
// Lazy Accounting backup file you can load with Setup -> Restore backup.
//
//   node qbo-to-lazy.js journal.json category-map.json > lazy-backup.json
//
// Every QuickBooks journal entry is balanced (debits = credits). Lazy Accounting
// is single-entry: each transaction sits on one account (bank, card, cash) and
// has one category. So each journal entry is split like this:
//   - one "primary" balance-sheet line is picked (a bank/card line if there is one)
//   - every P&L / equity line becomes a transaction on the primary account,
//     amount = -(debit - credit), category from category-map.json
//   - every other balance-sheet line becomes a pair of
//     "Transfer between accounts" transactions (that account and the primary)
// Result: every Lazy account ends at the QuickBooks balance and every category
// total equals the QuickBooks P&L line it maps to.

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

export function parseJournal(report) {
  const r = report.quickbooks_response || report.QueryResponse || report;
  const rows = [];
  const walk = (list) => {
    for (const row of list || []) {
      if (row.ColData) rows.push(row.ColData.map((c) => c.value ?? ""));
      if (row.Rows) walk(row.Rows.Row);
    }
  };
  walk(r.Rows.Row);
  // Columns: Date, Transaction Type, Num, Name, Memo/Description, Account #, Account, Debit, Credit
  const entries = [];
  let cur = null;
  for (const c of rows) {
    if (!c.some(Boolean)) { cur = null; continue; }
    if (c[0] && c[0] !== "0-00-00") {
      cur = { date: c[0], type: c[1], num: c[2], name: c[3], memo: c[4], lines: [] };
      entries.push(cur);
    }
    if (!cur) continue;
    const amt = Math.round(((+c[7] || 0) - (+c[8] || 0)) * 100) / 100;
    cur.lines.push({ name: c[3], memo: c[4], account: c[6], amount: amt });
  }
  return entries;
}

const r2 = (x) => Math.round(x * 100) / 100;
const hashOf = (t) => `${t.date}|${(+t.amount).toFixed(2)}|${String(t.desc).toLowerCase().replace(/\s+/g, " ").trim().slice(0, 40)}`;
const idOf = (s) => "qb" + createHash("sha1").update(s).digest("hex").slice(0, 16);

export function convert(entries, map) {
  // map.accounts:   { "QuickBooks account": { "name": "Lazy account", "type": "Checking", "last4": "1234" } }
  // map.categories: { "QuickBooks account": "Lazy category" }
  // map.skip:       [ { "type": "Bill", "date": "2026-12-01" } ]  entries to leave out (e.g. open bills you re-enter as Lazy bills)
  const acctOf = (a) => map.accounts[a]?.name;
  const isCash = (a) => ["Checking", "Savings", "Credit card", "Cash"].includes(map.accounts[a]?.type);
  const txns = [], unmapped = new Set();
  entries.forEach((e, k) => {
    if ((map.skip || []).some((s) => s.type === e.type && s.date === e.date)) return;
    const lines = e.lines.filter((l) => l.account && Math.abs(l.amount) > 0.004);
    if (!lines.length) return;
    const bs = lines.filter((l) => acctOf(l.account));
    const cats = lines.filter((l) => !acctOf(l.account));
    const prim = bs.find((l) => isCash(l.account)) || bs[0];
    const pAcct = prim ? acctOf(prim.account) : map.adjustmentsAccount || "QB adjustments";
    const desc = (e.name || e.memo || e.type || "").trim().slice(0, 120);
    const ref = `QB ${e.type}${e.num ? " #" + e.num : ""}`;
    let n = 0;
    const add = (account, amount, category, memo) => {
      memo = (memo || "").replace(/\s+/g, " ").trim();
      const t = { id: idOf(`${k}-${n++}`), date: e.date, desc, amount: r2(amount), category, account,
        memo: (ref + (memo && memo !== desc ? " · " + memo : "")).slice(0, 300), src: "quickbooks", biz: "main" };
      t.hash = hashOf(t);
      txns.push(t);
    };
    for (const l of cats) {
      const c = map.categories[l.account];
      if (!c) unmapped.add(l.account);
      add(pAcct, -l.amount, c || "Uncategorized", l.memo || e.memo);
    }
    for (const l of bs) {
      if (l === prim) continue;
      add(acctOf(l.account), l.amount, "Transfer between accounts", l.memo || e.memo);
      add(pAcct, -l.amount, "Transfer between accounts", l.memo || e.memo);
    }
  });
  return { txns, unmapped: [...unmapped] };
}

export function toBackup(txns, map, settings = {}) {
  const seen = new Map();
  for (const a of Object.values(map.accounts)) if (!seen.has(a.name)) seen.set(a.name, { name: a.name, type: a.type || "Other", last4: a.last4 || "", opening: 0, openDate: map.openDate || "2025-01-01" });
  if (txns.some((t) => t.account === (map.adjustmentsAccount || "QB adjustments"))) seen.set("QB adjustments", { name: map.adjustmentsAccount || "QB adjustments", type: "Other", opening: 0 });
  return {
    app: "lazy-accounting", version: 2, exported: new Date().toISOString(),
    settings: { ...settings, incomeCats: map.incomeCats || [], customExp: map.customExp || [], accounts: [...seen.values()], onboarded: true },
    businesses: [],
    collections: { txns, trips: [], invoices: [], people: [], pay: [], taxpay: [], customers: [], bills: [], submissions: [], receipts: [] },
  };
}

export function balances(txns) {
  const out = {};
  for (const t of txns) out[t.account] = r2((out[t.account] || 0) + t.amount);
  return out;
}

if (process.argv[1] && process.argv[1].endsWith("qbo-to-lazy.js")) {
  const [journalPath, mapPath] = process.argv.slice(2);
  if (!journalPath || !mapPath) { console.error("usage: node qbo-to-lazy.js journal.json category-map.json > backup.json"); process.exit(1); }
  const map = JSON.parse(readFileSync(mapPath, "utf8"));
  const { txns, unmapped } = convert(parseJournal(JSON.parse(readFileSync(journalPath, "utf8"))), map);
  if (unmapped.length) console.error("Unmapped QuickBooks accounts (left Uncategorized):", unmapped.join(", "));
  console.error("Ending balances:", JSON.stringify(balances(txns)));
  process.stdout.write(JSON.stringify(toBackup(txns, map, map.settings || {})));
}
