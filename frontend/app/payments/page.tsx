"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { apiFetch, downloadApiFile, type InvoiceRecord } from "@/lib/api-client";

type Receipt = {
  id: string;
  amount: number;
  currency: string;
  receiptNo?: string;
  reference?: string;
  paymentMethod?: string;
  createdAt: string;
};

function money(amount: number, currency: string) {
  return new Intl.NumberFormat(undefined, {
    style: "currency", currency, currencyDisplay: "code",
    maximumFractionDigits: 4,
  }).format(amount);
}

function ReceiptHistory({ invoice }: { invoice: InvoiceRecord }) {
  const [receipts, setReceipts] = useState<Receipt[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    apiFetch<Receipt[]>(`/api/billing/invoices/${encodeURIComponent(invoice.id)}/payments`, {
      cache: "no-store", signal: controller.signal,
    }).then(setReceipts).catch(e => {
      if (!controller.signal.aborted) setError(e.message || "Unable to load receipts.");
    });
    return () => controller.abort();
  }, [invoice.id, attempt]);

  async function download(receipt: Receipt) {
    setBusy(true);
    setError("");
    try {
      await downloadApiFile(
        `/api/finance/documents/payments/${encodeURIComponent(receipt.id)}/receipt/pdf`,
        `receipt-${receipt.receiptNo || receipt.id}.pdf`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Receipt download failed.");
    } finally {
      setBusy(false);
    }
  }

  return <section aria-label={`Receipts for ${invoice.invoiceNo}`}>
    {error && <p role="alert">{error} {!receipts &&
      <button className="btn" onClick={() => setAttempt(n => n + 1)}>Retry</button>}</p>}
    {!receipts && !error && <p role="status">Loading receipts…</p>}
    {receipts?.length === 0 && <p>No receipt records available.</p>}
    {receipts?.map(receipt => (
      <div className="actions" key={receipt.id} style={{ padding: 8 }}>
        <strong>{receipt.receiptNo || "Payment"}</strong>
        <span>{new Date(receipt.createdAt).toLocaleDateString()}</span>
        <span>{receipt.paymentMethod?.replaceAll("_", " ")} · {receipt.reference}</span>
        <strong>{money(receipt.amount, receipt.currency)}</strong>
        <button className="btn btn-small" disabled={busy} onClick={() => void download(receipt)}>Download receipt</button>
      </div>
    ))}
  </section>;
}

function InvoiceRow({ invoice }: { invoice: InvoiceRecord }) {
  const [expanded, setExpanded] = useState(false);
  const overdue = invoice.balance > 0 && (invoice.daysOverdue ?? 0) > 0;
  return <>
    <tr>
      <td><strong>{invoice.invoiceNo}</strong><br/>{invoice.client || "—"}</td>
      <td>{invoice.dueDate || "—"}<br/>
        <span className={overdue ? "status status-danger" : "status status-neutral"}>
          {overdue ? `${invoice.daysOverdue} days overdue` : invoice.status}
        </span>
      </td>
      <td>{money(invoice.invoiceAmount, invoice.currency)}</td>
      <td>{money(invoice.amountPaid, invoice.currency)}</td>
      <td><strong>{money(invoice.balance, invoice.currency)}</strong></td>
      <td><div className="actions">
        {invoice.balance > 0 &&
          <Link className="btn btn-primary btn-small" href={`/billing?invoiceId=${encodeURIComponent(invoice.id)}#record-collection`}>Receive payment →</Link>}
        {invoice.amountPaid > 0 &&
          <button className="btn btn-small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Hide receipts" : "View receipts"}
          </button>}
      </div></td>
    </tr>
    {expanded && <tr><td colSpan={6}><ReceiptHistory invoice={invoice} /></td></tr>}
  </>;
}

export default function PaymentsPage() {
  const { accessToken, isLoading } = useAuth();
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("OPEN");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!accessToken) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setInvoices([]);
    apiFetch<InvoiceRecord[]>("/api/commercial/invoices", { signal: controller.signal, cache: "no-store" })
      .then(rows => { if (!controller.signal.aborted) setInvoices(rows); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message || "Invoices unavailable."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [accessToken, refresh]);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter(inv => {
      if (filter === "OPEN" && inv.balance <= 0) return false;
      if (filter === "OVERDUE" && !(inv.balance > 0 && (inv.daysOverdue ?? 0) > 0)) return false;
      if (filter === "RECEIVED" && inv.amountPaid <= 0) return false;
      return `${inv.invoiceNo} ${inv.client || ""}`.toLowerCase().includes(q);
    }).sort((a, b) => (b.daysOverdue || 0) - (a.daysOverdue || 0));
  }, [invoices, search, filter]);
  if (isLoading || !accessToken) return null;
  return <main className="page">
    <div className="page-head">
      <div>
        <div className="eyebrow">WORKFLOW · STEP 6 OF 7</div>
        <h1 className="page-title">Customer payments</h1>
        <p className="page-subtitle">Review overdue balances, record collections against issued invoices and download receipts.</p>
      </div>
      <div className="actions">
        <Link className="btn" href="/billing">← Invoices</Link>
        <Link className="btn btn-primary" href="/reports">Reports →</Link>
      </div>
    </div>
    <section className="card" style={{ marginTop: 20 }}>
      <div className="actions" style={{ marginBottom: 16 }}>
        <label className="field">Search invoice or customer
          <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Invoice number or customer" />
        </label>
        <label className="field">Show
          <select value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="OPEN">Open balances</option>
            <option value="OVERDUE">Overdue only</option>
            <option value="RECEIVED">With payments</option>
            <option value="ALL">All invoices</option>
          </select>
        </label>
        <button className="btn" disabled={loading} onClick={() => setRefresh(n => n + 1)}>Refresh</button>
        <span role="status">{loading ? "Loading invoices…" : !error && `${rows.length} invoices`}</span>
      </div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Invoice / customer</th><th>Due / status</th><th>Invoiced</th><th>Received</th><th>Outstanding</th><th>Actions</th></tr></thead>
        <tbody>
          {rows.map(invoice => <InvoiceRow key={invoice.id} invoice={invoice} />)}
          {!error && !loading && !rows.length && <tr><td colSpan={6}>No matching invoices. Try another filter or search.</td></tr>}
        </tbody>
      </table></div>
    </section>
  </main>;
}
