"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Icon, { type IconName } from "@/components/Icon";
import { operationsApi } from "@/lib/api-client";
import styles from "./operations.module.css";
import { useAuth } from "@/lib/auth-context";

type Destination = {
  title: string;
  detail: string;
  icon: IconName;
  href: string;
  roles: string[];
};
const exceptionRoles = ["ADMIN", "MANAGER", "OPERATIONS"];

const destinations: Destination[] = [
  {
    title: "Air cargo & AWBs",
    detail: "Bookings, air waybills and airline workflows",
    href: "/air-cargo",
    icon: "plane",
    roles: ["ADMIN", "MANAGER", "OPERATIONS", "AIR_CARGO"],
  },
  {
    title: "Road dispatch & fleet",
    detail: "Assign trips, transport and drivers",
    href: "/trips",
    icon: "truck",
    roles: ["ADMIN", "MANAGER", "OPERATIONS", "DISPATCH"],
  },
  {
    title: "Warehouses & inventory",
    detail: "Receiving, storage and inventory movements",
    href: "/warehouses",
    icon: "warehouse",
    roles: ["ADMIN", "MANAGER", "OPERATIONS", "WAREHOUSE"],
  },
  {
    title: "Multimodal & ocean",
    detail: "Transport legs and sea freight registers",
    href: "/multimodal",
    icon: "ship",
    roles: [
      "ADMIN",
      "MANAGER",
      "OPERATIONS",
      "AIR_CARGO",
      "DISPATCH",
      "WAREHOUSE",
    ],
  },
  {
    title: "Customs & documents",
    detail: "Shipment documents and customs evidence",
    href: "/documents",
    icon: "file",
    roles: ["ADMIN", "MANAGER", "OPERATIONS", "AIR_CARGO"],
  },
  {
    title: "Exceptions & follow-up",
    detail: "Delayed or blocked shipments and next actions",
    href: "/exceptions",
    icon: "bell",
    roles: exceptionRoles,
  },
  {
    title: "Mobile evidence queue",
    detail: "Capture evidence offline and sync it when connected",
    href: "/mobile-ops",
    icon: "check",
    roles: ["ADMIN", "MANAGER", "OPERATIONS", "DISPATCH", "WAREHOUSE"],
  },
];

type ExceptionSummary =
  | { status: "loading" | "error" }
  | { status: "ready"; counts: Awaited<ReturnType<typeof operationsApi.openExceptionSummary>> };

function ExceptionQueue() {
  const [summary, setSummary] = useState<ExceptionSummary>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    operationsApi.openExceptionSummary().then(
      (counts) => {
        if (active) setSummary({ status: "ready", counts });
      },
      () => {
        if (active) setSummary({ status: "error" });
      },
    );
    return () => { active = false; };
  }, [attempt]);

  return (
    <section className={styles.queue} aria-labelledby="exception-heading">
      <div className={styles.queueIcon}><Icon name="bell" size={22} /></div>
      <div className={styles.queueBody}>
        <h2 id="exception-heading">Open exceptions</h2>
        <div className={styles.queueStatus} role="status">
          {summary.status === "loading" && "Loading incident counts…"}
          {summary.status === "error" && "Incident counts are temporarily unavailable."}
          {summary.status === "ready" && (
            <div className={styles.metrics}>
              <span><strong>{summary.counts.open}</strong> open</span>
              <span>
                <strong>{summary.counts.critical}</strong> critical
              </span>
              <span>
                <strong>{summary.counts.unassigned}</strong> unassigned
              </span>
            </div>
          )}
        </div>
      </div>
      <div className={styles.queueActions}>
        {summary.status === "error" && (
          <button className={styles.retry} type="button" onClick={() => {
            setSummary({ status: "loading" });
            setAttempt((value) => value + 1);
          }}>Retry</button>
        )}
        <Link className={styles.queueLink} href="/exceptions">
          Review incidents <Icon name="arrow" size={16} />
        </Link>
      </div>
    </section>
  );
}

export default function OperationsWorkspace() {
  const { role, isLoading, accessToken, tenantId } = useAuth();
  const allowed = destinations.filter(({ roles }) => roles.includes(role ?? ""));

  return (
    <main className="page">
      <header className={styles.header}>
        <h1 className="page-title">Operations</h1>
        <p className="page-subtitle">
          Coordinate freight, dispatch, warehouse activity and shipment exceptions.
        </p>
      </header>
      {isLoading ? (
        <p role="status">Loading your workspace…</p>
      ) : accessToken && allowed.length > 0 ? (
        <>
          {exceptionRoles.includes(role ?? "") && <ExceptionQueue key={tenantId} />}
          <section aria-labelledby="workspaces-heading">
            <h2 className={styles.sectionTitle} id="workspaces-heading">Workspaces</h2>
            <div className={styles.grid}>
              {allowed.map(({ href, icon, title, detail }) => (
                <Link key={href} href={href} className={styles.card}>
                  <span className={styles.cardIcon}><Icon name={icon} size={22} /></span>
                  <span className={styles.cardTitle}>{title}</span>
                  <span className={styles.cardDetail}>{detail}</span>
                  <span className={styles.cardArrow}><Icon name="arrow" size={17} /></span>
                </Link>
              ))}
            </div>
          </section>
        </>
      ) : accessToken ? (
        <p>Your account does not have access to operations. Contact an administrator.</p>
      ) : null}
    </main>
  );
}
