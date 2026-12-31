"use client";

import { useEffect, useState } from "react";
import { shipmentsApi, type Page, type Shipment } from "@/lib/api-client";

export function includeShipment(rows: Shipment[], item: Shipment) {
  return [item, ...rows.filter((row) => row.id !== item.id)];
}

/** Search beyond the recent shipments in a form without loading the full register. */
export default function ShipmentLookup({ choose, disabled, deliveredOnly = false }: {
  choose: (item: Shipment) => void;
  disabled?: boolean;
  deliveredOnly?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<Page<Shipment> | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const q = query.trim();

  useEffect(() => {
    setResult(null);
    setError("");
    if (!q || disabled) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const rows = await shipmentsApi.list({ q, page, size: 8 }, { signal: controller.signal });
        if (!controller.signal.aborted) setResult(rows);
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Search failed");
      }
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [q, page, disabled, retry]);

  function reset() {
    setQuery("");
    setPage(0);
  }

  return (
    <div className="field field-span-2" style={{ minWidth: 0, flex: "1 1 100%" }}>
      <label>
        Search all shipments
        <input className="input" type="search" value={query} maxLength={100}
          disabled={disabled} placeholder="Reference, customer, invoice or destination"
          onChange={(event) => { setQuery(event.target.value); setPage(0); }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
            if (event.key === "Escape") reset();
          }} />
      </label>
      {q && !disabled && (
        <div className="card-muted" aria-live="polite">
          {error ? <p role="alert">{error} <button type="button" className="btn" onClick={() => setRetry(retry + 1)}>Retry</button></p>
            : !result ? "Searching…" : !result.content.length ? "No matching shipments."
            : <>
              <p>{result.totalElements} matches · Page {page + 1} of {result.totalPages}</p>
              {result.content.map(item => {
                const eligible = !deliveredOnly || ["DELIVERED", "COMPLETED"].includes(item.status);
                return <button key={item.id} className="btn" type="button" disabled={!eligible}
                  style={{ display: "block", width: "100%", textAlign: "left", whiteSpace: "normal", marginBottom: 4 }}
                  onClick={() => { choose(item); reset(); }}>
                  <strong>{item.referenceCode}</strong> · {item.clientName || "Unassigned"} · {item.status.replaceAll("_", " ")}
                </button>;
              })}
              {result.totalPages > 1 && <div className="actions">
                <button type="button" className="btn" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
                <button type="button" className="btn" disabled={page + 1 >= result.totalPages} onClick={() => setPage(page + 1)}>Next</button>
              </div>}
            </>}
        </div>
      )}
    </div>
  );
}
