"use client";

import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import ShipmentCreateForm from "@/components/ShipmentCreateForm";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { ApiError, Shipment, shipmentsApi } from "@/lib/api-client";
import { useAuth } from "@/lib/auth-context";

const MODES = [
  "ALL",
  "AIR",
  "ROAD",
  "SEA",
  "RAIL",
  "INLAND_WATERWAY",
  "COURIER",
  "LAST_MILE",
  "RORO",
  "PROJECT_CARGO",
];
const STATUSES = [
  "ALL",
  "PENDING",
  "PLANNING",
  "BOOKED",
  "PICKED_UP",
  "DEPARTED",
  "IN_TRANSIT",
  "ARRIVED",
  "CUSTOMS",
  "CUSTOMS_CLEARED",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "COMPLETED",
  "ON_HOLD",
  "CANCELLED",
];

function money(value: number | null | undefined, currency = "USD"): string {
  if (value == null) {
    return "—";
  }

  return `${currency} ${value.toLocaleString(undefined, {
    maximumFractionDigits: 2,
  })}`;
}

function statusClass(status: string): string {
  if (status === "DELIVERED" || status === "COMPLETED") {
    return "status status-success";
  }

  if (status === "ON_HOLD" || status === "CUSTOMS") {
    return "status status-warning";
  }

  if (status === "CANCELLED") {
    return "status status-danger";
  }

  return "status status-neutral";
}

export default function ShipmentsPage() {
  return (
    <Suspense
      fallback={
        <main className="page">
          <p>Loading shipments…</p>
        </main>
      }
    >
      <ShipmentWorkspace />
    </Suspense>
  );
}

function ShipmentWorkspace() {
  const searchParams = useSearchParams();
  const creating = searchParams.get("create") === "1";
  const router = useRouter();

  const { accessToken, isLoading } = useAuth();

  const [shipments, setShipments] = useState<Shipment[]>([]);

  const [query, setQuery] = useState("");

  const [mode, setMode] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(0);
  const [totalElements, setTotalElements] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!isLoading && !accessToken) {
      router.push("/login");
    }
  }, [isLoading, accessToken, router]);

  useEffect(() => {
    if (!accessToken) return;

    let active = true;
    const timer = window.setTimeout(() => {
      setError("");
      setLoading(true);

      shipmentsApi
        .list({ page, size: 50, q: query.trim(), mode, status })
        .then((response) => {
          if (!active) return;
          setShipments(response.content);
          setTotalElements(response.totalElements);
          setTotalPages(response.totalPages);
        })
        .catch((exception) => {
          if (!active) return;
          setError(
            exception instanceof ApiError
              ? exception.message
              : "Failed to load shipments. Check your connection and try again.",
          );
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [accessToken, page, query, mode, status, reloadKey]);

  useEffect(() => {
    setPage(0);
  }, [query, mode, status]);

  const rows = shipments;

  if (isLoading || !accessToken) {
    return null;
  }
  if (creating)
    return (
      <>
        <main className="page">
          <div className="alert alert-warning" role="alert">
            Normal workflow: Customer → accepted Quote → Shipment. Manual entry
            is for authorized legacy or exceptional records only.
            <Link href="/commercial"> Return to quotations</Link>
          </div>
        </main>
        <ShipmentCreateForm />
      </>
    );

  const grossWeight = rows.reduce(
    (sum, shipment) => sum + (shipment.grossWeightKg ?? 0),
    0,
  );

  const chargeableWeight = rows.reduce(
    (sum, shipment) => sum + (shipment.chargeableWeightKg ?? 0),
    0,
  );

  // Never add amounts denominated in different currencies.
  const totals = new Map<string, { billed: number; outstanding: number }>();
  for (const row of rows) {
    const code = row.currency?.trim().toUpperCase() || "Unspecified";
    const sum = totals.get(code) ?? { billed: 0, outstanding: 0 };
    sum.billed += row.amountBilledToClient ?? 0;
    sum.outstanding += row.amountRemaining ?? 0;
    totals.set(code, sum);
  }
  function balances(field: "billed" | "outstanding") {
    if (!totals.size) return "—";
    return Array.from(totals, ([code, sum]) => (
      <div key={code}>{money(sum[field], code)}</div>
    ));
  }

  const activeShipments = rows.filter(
    (shipment) =>
      !["DELIVERED", "COMPLETED", "CANCELLED"].includes(shipment.status),
  ).length;

  const deliveredShipments = rows.filter(
    (shipment) =>
      shipment.status === "DELIVERED" || shipment.status === "COMPLETED",
  ).length;

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">AAL / OPERATIONS REGISTER</div>

          <h1 className="page-title">Step 3 · Shipments</h1>

          <p className="page-subtitle">
            The digital daily shipment ledger for Aviation Africa Logistics Ltd
            — operational, cargo and financial information in one controlled
            record.
          </p>
        </div>

        <div className="actions">
          <Link className="btn" href="/commercial">
            ← Accepted quotations
          </Link>
          <Link className="btn btn-primary" href="/deliveries">
            Step 4 · Delivery / POD →
          </Link>
        </div>
      </div>

      {error && (
        <div className="alert alert-error aal-alert" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="btn"
            onClick={() => setReloadKey((value) => value + 1)}
            disabled={loading}
          >
            {loading ? "Retrying…" : "Retry"}
          </button>
        </div>
      )}
      {loading && (
        <div className="aal-register-loading" role="status" aria-live="polite">
          Loading shipment register…
        </div>
      )}

      <section className="register-overview">
        <div className="register-overview-copy">
          <span>AAL DAILY OPERATING LEDGER</span>

          <h2>Shipment register</h2>

          <p>
            Search by shipment, customer or route. Totals reflect the current page.
          </p>
        </div>

        <div className="register-overview-stats">
          <div>
            <span>RECORDS</span>
            <strong>{totalElements.toLocaleString()}</strong>
          </div>

          <div>
            <span>GROSS KG</span>
            <strong>{grossWeight.toLocaleString()}</strong>
          </div>

          <div>
            <span>CHARGEABLE KG</span>
            <strong>{chargeableWeight.toLocaleString()}</strong>
          </div>
        </div>
      </section>

      <div className="grid grid-4 shipment-kpis">
        <div className="card kpi premium-kpi">
          <div className="kpi-label">Active shipments</div>

          <div className="kpi-value">{activeShipments}</div>

          <div className="kpi-meta">Currently in execution</div>
        </div>

        <div className="card kpi premium-kpi">
          <div className="kpi-label">Client billing</div>

          <div className="kpi-value">{balances("billed")}</div>

          <div className="kpi-meta">Shipment pricing on this page</div>
        </div>

        <div className="card kpi premium-kpi">
          <div className="kpi-label">Outstanding</div>

          <div className="kpi-value">{balances("outstanding")}</div>

          <div className="kpi-meta">Customer balances on this page</div>
        </div>

        <div className="card kpi premium-kpi">
          <div className="kpi-label">Delivered</div>

          <div className="kpi-value">{deliveredShipments}</div>

          <div className="kpi-meta">Completed movements</div>
        </div>
      </div>

      <section className="card shipment-register-card">
        <div className="register-head">
          <div>
            <div className="eyebrow">DAILY SHIPMENT LEDGER</div>

            <h2 className="card-title">AAL shipment records</h2>

            <p className="card-muted">
              Search AWB/reference, client, commodity, airline, invoice or
              route.
            </p>
          </div>

          <div className="register-tools">
            <input
              className="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search shipment, client, AWB, invoice…"
              aria-label="Search shipments"
            />

            <div className="filter-group">
              {MODES.map((item) => (
                <button
                  key={item}
                  type="button"
                  className={
                    mode === item ? "filter-button active" : "filter-button"
                  }
                  onClick={() => setMode(item)}
                >
                  {item}
                </button>
              ))}
            </div>
            <select
              className="input"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              aria-label="Filter shipment status"
            >
              {STATUSES.map((item) => (
                <option key={item} value={item}>
                  {item === "ALL" ? "All statuses" : item.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="table-wrap">
          <table className="table shipment-table">
            <thead>
              <tr>
                <th>Shipment / AWB</th>
                <th>Client</th>
                <th>Route</th>
                <th>Commodity</th>
                <th>Gross kg</th>
                <th>Volumetric kg</th>
                <th>Chargeable kg</th>
                <th>Billed</th>
                <th>Balance</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>

            <tbody>
              {rows.map((shipment) => (
                <tr key={shipment.id}>
                  <td>
                    <Link
                      href={`/shipments/${shipment.id}`}
                      className="table-link strong-link"
                    >
                      {shipment.referenceCode}
                    </Link>

                    <div className="card-muted">
                      {shipment.invoiceNo ||
                        shipment.airlineUsed ||
                        "No invoice"}
                    </div>
                  </td>

                  <td>
                    <strong>{shipment.clientName || "—"}</strong>

                    <div className="card-muted">{shipment.contact || ""}</div>
                  </td>

                  <td>
                    <div className="route-cell">
                      <span>
                        {shipment.originCityPort ||
                          shipment.originAddress ||
                          "Origin"}
                      </span>

                      <IconArrow />

                      <span>
                        {shipment.destinationCityPort ||
                          shipment.destinationAddress ||
                          "Destination"}
                      </span>
                    </div>
                  </td>

                  <td>{shipment.commodity || "—"}</td>

                  <td>{shipment.grossWeightKg ?? "—"}</td>

                  <td>{shipment.volumetricWeightKg ?? "—"}</td>

                  <td>
                    <strong>
                      {shipment.chargeableWeightKg ?? shipment.weightKg ?? "—"}
                    </strong>
                  </td>

                  <td>
                    {money(
                      shipment.amountBilledToClient,
                      shipment.currency || "Unspecified",
                    )}
                  </td>

                  <td>
                    <strong>
                      {money(
                        shipment.amountRemaining,
                        shipment.currency || "Unspecified",
                      )}
                    </strong>
                  </td>

                  <td>
                    <span className={statusClass(shipment.status)}>
                      {shipment.status.replaceAll("_", " ")}
                    </span>
                  </td>

                  <td>
                    <Link
                      className="btn btn-small"
                      href={`/shipments/${shipment.id}`}
                    >
                      Open
                    </Link>
                  </td>
                </tr>
              ))}

              {!rows.length && (
                <tr>
                  <td colSpan={11} className="empty">
                    No AAL shipment records match the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="page-head" style={{ marginTop: 14, marginBottom: 0 }}>
          <div className="card-muted">
            Showing {rows.length ? page * 50 + 1 : 0}–
            {Math.min(page * 50 + rows.length, totalElements)} of{" "}
            {totalElements.toLocaleString()} shipments
          </div>
          <div className="actions">
            <button
              className="btn btn-small"
              type="button"
              disabled={page === 0}
              onClick={() => setPage((current) => Math.max(0, current - 1))}
            >
              Previous
            </button>
            <span className="card-muted">
              Page {totalPages ? page + 1 : 0} / {totalPages || 0}
            </span>
            <button
              className="btn btn-small"
              type="button"
              disabled={page + 1 >= totalPages}
              onClick={() =>
                setPage((current) => Math.min(totalPages - 1, current + 1))
              }
            >
              Next
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}

function IconArrow() {
  return <span className="route-arrow-mini">→</span>;
}
