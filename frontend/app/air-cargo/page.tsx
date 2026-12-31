"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  airCargoApi,
  AirCargoFlight,
  AirCargoBookingResponse,
  AirCargoAirline,
  AirCargoAirlineDirectory,
  ApiError,
  RouteOption,
  Shipment,
  shipmentsApi,
} from "@/lib/api-client";
import { useAuth } from "@/lib/auth-context";
import Icon from "@/components/Icon";

function dateRange(date: string): { from: string; to: string } {
  const start = new Date(`${date}T00:00:00.000Z`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { from: start.toISOString(), to: end.toISOString() };
}

function text(value: unknown): string {
  return value == null ? "—" : String(value);
}

function airportCode(
  value: string | null | undefined,
  fallback: string,
): string {
  const candidate = (value || "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(candidate)
    ? candidate
    : fallback.trim().toUpperCase();
}

export default function AirCargoPage() {
  const { accessToken, isLoading } = useAuth();
  const router = useRouter();

  const [origin, setOrigin] = useState("NBO");
  const [destination, setDestination] = useState("KGL");
  const [weight, setWeight] = useState("100");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [flights, setFlights] = useState<AirCargoFlight[]>([]);
  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [shipmentId, setShipmentId] = useState("");
  const [selected, setSelected] = useState<AirCargoFlight | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const searchVersion = useRef(0);
  const [optimizing, setOptimizing] = useState(false);
  const [verifyingProvider, setVerifyingProvider] = useState(false);
  const [verifyingAllProviders, setVerifyingAllProviders] = useState(false);
  const [providerVerification, setProviderVerification] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [providerVerificationAll, setProviderVerificationAll] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [booking, setBooking] = useState(false);
  const [bookings, setBookings] = useState<AirCargoBookingResponse[]>([]);
  const [lastBooking, setLastBooking] =
    useState<AirCargoBookingResponse | null>(null);
  const [etaHistory, setEtaHistory] = useState<Record<string, unknown>[]>([]);
  const [integrationHealth, setIntegrationHealth] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [airlineDirectory, setAirlineDirectory] =
    useState<AirCargoAirlineDirectory | null>(null);
  const [airlineFilter, setAirlineFilter] = useState("");
  const liveSearchConfigured = integrationHealth?.liveSearchConfigured === true;
  const externalConfigured = integrationHealth?.configured === true;

  useEffect(() => {
    if (!isLoading && !accessToken) router.push("/login");
  }, [isLoading, accessToken, router]);

  useEffect(() => {
    if (!accessToken) return;

    let active = true;
    const bookingTimer = window.setTimeout(() => {
      airCargoApi
        .bookings()
        .then((rows) => {
          if (active) setBookings(rows);
        })
        .catch(() => undefined);
    }, 350);

    airCargoApi
      .integrationHealth()
      .then((health) => {
        if (active) setIntegrationHealth(health);
      })
      .catch(() => undefined);

    airCargoApi
      .airlines()
      .then((directory) => {
        if (active) setAirlineDirectory(directory);
      })
      .catch(() => undefined);

    shipmentsApi
      .list({ page: 0, size: 25, mode: "AIR" })
      .then((response) =>
        setShipments(
          response.content.filter(
            (shipment) => shipment.transportMode === "AIR",
          ),
        ),
      )
      .catch((e) => {
        if (!active) return;
        setError(
          e instanceof ApiError ? e.message : "Unable to load shipments",
        );
      });

    return () => {
      active = false;
      window.clearTimeout(bookingTimer);
    };
  }, [accessToken]);

  const liveCarrierCodes = useMemo(
    () =>
      new Set(
        flights
          .map((flight) => flight.carrierCode?.trim().toUpperCase())
          .filter((code): code is string => Boolean(code)),
      ),
    [flights],
  );

  const filteredAirlines = useMemo(() => {
    const query = airlineFilter.trim().toLowerCase();
    const rows = airlineDirectory?.airlines ?? [];
    if (!query) return rows;
    return rows.filter((airline) =>
      [
        airline.name,
        airline.cargoBrand,
        airline.iataCode,
        airline.icaoCode,
        airline.country,
        airline.region,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [airlineDirectory, airlineFilter]);

  const airlineConnectionLabel = (airline: AirCargoAirline) => {
    const code = airline.iataCode.toUpperCase();
    if (liveCarrierCodes.has(code)) return "LIVE ON THIS SEARCH";

    const configured = new Set(
      (airlineDirectory?.configuredProviders ?? []).map((value) =>
        value.toUpperCase(),
      ),
    );
    if (configured.has("QATAR") && code === "QR") return "DIRECT SEARCH READY";
    if (configured.has("LHCARGO") && code === "LH") return "TRACKING READY";
    if (
      configured.has("CARGOAI") &&
      airline.providerPaths.includes("CARGOAI")
    ) {
      return "NETWORK PROVIDER READY";
    }
    return "CONNECT PROVIDER";
  };

  const selectedShipment = useMemo(
    () => shipments.find((shipment) => shipment.id === shipmentId) ?? null,
    [shipments, shipmentId],
  );

  // When no live airline schedule is configured, keep the air desk usable by
  // exposing the shipment's own flight as an explicit AAL planning request.
  // It is never presented as live carrier capacity.
  const planningFlight = useMemo<AirCargoFlight | null>(() => {
    if (!selectedShipment || liveSearchConfigured) return null;

    const carrierName =
      selectedShipment.airlineUsed ||
      selectedShipment.carrierName ||
      "AAL Planning";
    const carrierCode =
      carrierName
        .trim()
        .toUpperCase()
        .replace(/[^A-Z]/g, "")
        .slice(0, 3) || "AAL";

    // A shipment can enter the air desk before an airline flight number has
    // been assigned.  Keep that workflow bookable as an internal planning
    // request instead of disabling the only action on the page.
    const generatedFlightNumber = `AAL-PLAN-${selectedShipment.referenceCode
      .replace(/[^A-Z0-9]/gi, "")
      .slice(-12)}`;
    const flightNumber =
      selectedShipment.flightNumber?.trim() || generatedFlightNumber;

    const scheduledDeparture = selectedShipment.etd
      ? new Date(selectedShipment.etd)
      : new Date(Date.now() + 2 * 60 * 60 * 1000);
    const departure =
      scheduledDeparture.getTime() > Date.now() + 60_000
        ? scheduledDeparture
        : new Date(Date.now() + 2 * 60 * 60 * 1000);
    const scheduledArrival = selectedShipment.eta
      ? new Date(selectedShipment.eta)
      : new Date(departure.getTime() + 2 * 60 * 60 * 1000);
    const arrival =
      scheduledArrival.getTime() > departure.getTime()
        ? scheduledArrival
        : new Date(departure.getTime() + 2 * 60 * 60 * 1000);

    return {
      id: `planning-${selectedShipment.id}`,
      carrierCode,
      carrierName,
      flightNumber,
      origin: airportCode(selectedShipment.originCityPort, origin),
      destination: airportCode(
        selectedShipment.destinationCityPort,
        destination,
      ),
      departure: departure.toISOString(),
      arrival: arrival.toISOString(),
      totalCapacityKg: 0,
      availableCapacityKg: 0,
      status: "PLANNING",
      source: "AAL_PLANNING",
    };
  }, [selectedShipment, origin, destination, externalConfigured]);

  const bookingFlight = selected || planningFlight;
  const displayFlights = flights.length
    ? flights
    : planningFlight
      ? [planningFlight]
      : [];

  useEffect(() => {
    if (!shipmentId && shipments.length === 1) {
      setShipmentId(shipments[0].id);
    }
  }, [shipmentId, shipments]);

  if (isLoading || !accessToken) return null;

  async function search() {
    const requestedWeight = Number(weight);
    const from = origin.trim().toUpperCase();
    const to = destination.trim().toUpperCase();

    if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) {
      setError(
        "Origin and destination must be valid three-letter airport codes.",
      );
      return;
    }
    if (from === to) {
      setError("Origin and destination must be different.");
      return;
    }
    if (!Number.isFinite(requestedWeight) || requestedWeight <= 0) {
      setError("Chargeable weight must be greater than zero.");
      return;
    }

    const version = ++searchVersion.current;
    setOptimizing(false);
    setLoading(true);
    setError("");
    setMessage("");
    setSelected(null);

    try {
      const range = dateRange(date);
      const request = {
        origin: from,
        destination: to,
        weightKg: requestedWeight,
        ...range,
      };
      // Search live providers first so the user can see real offers immediately.
      // Route optimization runs against that persisted snapshot without blocking
      // the first result render.
      const flightResults = await airCargoApi.searchFlights(request);
      if (version !== searchVersion.current) return;
      setFlights(flightResults);
      setRoutes([]);
      setOptimizing(true);
      void airCargoApi
        .optimizeRoutes(request)
        .then((results) => {
          if (version === searchVersion.current) setRoutes(results);
        })
        .catch(() => {
          if (version === searchVersion.current) setError("Route recommendations unavailable.");
        })
        .finally(() => {
          if (version === searchVersion.current) setOptimizing(false);
        });
    } catch (e) {
      if (version === searchVersion.current) {
        setError(e instanceof ApiError ? e.message : "Air cargo search failed");
      }
    } finally {
      if (version === searchVersion.current) setLoading(false);
    }
  }

  async function verifyAllProviders() {
    const requestedWeight = Number(weight);
    if (!Number.isFinite(requestedWeight) || requestedWeight <= 0) {
      setError("Chargeable weight must be greater than zero.");
      return;
    }
    setVerifyingAllProviders(true);
    setProviderVerificationAll(null);
    setError("");
    try {
      const range = dateRange(date);
      const result = await airCargoApi.verifyAllProviders({
        origin: origin.trim().toUpperCase(),
        destination: destination.trim().toUpperCase(),
        weightKg: requestedWeight,
        ...range,
      });
      setProviderVerificationAll(result);
      const connected = Number(result.reachableProviderCount ?? 0);
      const total = Number(result.providerCount ?? 0);
      setMessage(
        `Airline connectivity test: ${connected}/${total} configured providers reachable.`,
      );
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : "Airline connectivity test failed",
      );
    } finally {
      setVerifyingAllProviders(false);
    }
  }

  async function verifyProvider() {
    const provider = String(
      integrationHealth?.activeProvider || integrationHealth?.provider || "",
    ).trim();
    if (!provider || provider === "NONE") {
      setError("No configured airline provider is available to verify.");
      return;
    }
    const requestedWeight = Number(weight);
    const range = dateRange(date);
    setVerifyingProvider(true);
    setProviderVerification(null);
    setError("");
    try {
      const result = await airCargoApi.verifyProvider({
        providerCode: provider,
        origin: origin.trim().toUpperCase(),
        destination: destination.trim().toUpperCase(),
        weightKg: requestedWeight,
        ...range,
      });
      setProviderVerification(result);
      const status = String(result.status || "");
      setMessage(
        status === "CONNECTED"
          ? `${provider} live connection verified${result.offerCount != null ? ` · ${result.offerCount} offers` : ""}.`
          : `${provider} verification returned ${status || "an inconclusive result"}.`,
      );
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message
          : "Airline provider verification failed",
      );
    } finally {
      setVerifyingProvider(false);
    }
  }

  async function book() {
    if (!bookingFlight || !shipmentId) {
      setError(
        "Select an air shipment with a flight number before requesting a booking.",
      );
      return;
    }

    const requestedWeight = Number(weight);
    if (!Number.isFinite(requestedWeight) || requestedWeight <= 0) {
      setError("Chargeable weight must be greater than zero.");
      return;
    }

    setBooking(true);
    setError("");
    setMessage("");

    try {
      const result = await airCargoApi.book({
        shipmentId,
        carrierCode: bookingFlight.carrierCode,
        carrierName: bookingFlight.carrierName,
        flightNumber: bookingFlight.flightNumber,
        departureTime: bookingFlight.departure,
        arrivalTime: bookingFlight.arrival ?? undefined,
        originCode: bookingFlight.origin,
        destinationCode: bookingFlight.destination,
        weightKg: requestedWeight,
        serviceLevel: "STANDARD",
        idempotencyKey: `AAL-AIR-${shipmentId}-${bookingFlight.id}-${requestedWeight}`,
        providerReference: bookingFlight.providerReference ?? undefined,
        providerCode:
          bookingFlight.providerCode ??
          (bookingFlight.source !== "AAL_PLANNING"
            ? bookingFlight.source
            : undefined),
      });

      setBookings((current) => [
        result,
        ...current.filter((row) => row.id !== result.id),
      ]);
      setLastBooking(result);
      const resultStatus = String(result.status || "REQUESTED").toUpperCase();
      if (
        resultStatus === "CONFIRMED" ||
        resultStatus === "BOOKED" ||
        resultStatus === "BOOKING_CONFIRMED"
      ) {
        setMessage(
          `Airline booking confirmed${result.confirmationNumber ? ` · ${result.confirmationNumber}` : ""}. The confirmation is stored against the shipment.`,
        );
      } else if (
        result.provider === "AAL_OPERATIONS_QUEUE" ||
        resultStatus === "REQUESTED"
      ) {
        setMessage(
          `Booking request ${result.id.slice(0, 8)}… is now in the AAL Operations Booking Queue. No airline was contacted because no live booking provider is configured.`,
        );
      } else if (resultStatus === "PENDING_PROVIDER") {
        setMessage(
          `Booking ${result.id.slice(0, 8)}… was submitted to ${result.provider || "the connected provider"} and is awaiting the provider response.`,
        );
      } else {
        setMessage(
          `Booking ${resultStatus.toLowerCase()}${result.confirmationNumber ? ` · ${result.confirmationNumber}` : ""}.`,
        );
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Booking failed");
    } finally {
      setBooking(false);
    }
  }

  async function cancelBooking(row: AirCargoBookingResponse) {
    if (
      !window.confirm(
        `Cancel booking ${row.confirmationNumber || row.providerReference || row.id}?`,
      )
    )
      return;
    try {
      const result = await airCargoApi.cancelBooking(row.id, {
        reason: "Operational amendment",
        idempotencyKey: `AAL-CANCEL-${row.id}`,
      });
      setBookings((current) =>
        current.map((item) => (item.id === result.id ? result : item)),
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Cancellation failed");
    }
  }

  async function refreshShipmentEta() {
    if (!shipmentId) {
      setError("Select a shipment before refreshing ETA.");
      return;
    }
    try {
      await airCargoApi.refreshEta(shipmentId);
      const history = await airCargoApi.etaHistory(shipmentId);
      setEtaHistory(history as Record<string, unknown>[]);
      setMessage("Flight status and ETA refreshed.");
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "ETA refresh failed";
      setError(message);
    }
  }

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow">Air freight intelligence</div>
          <h1 className="page-title">Capacity & booking desk</h1>
          <p className="page-subtitle">
            Search live airline rates and capacity across every connected
            airline/provider, then select a bookable option and create the
            airline booking from AAL.
          </p>
        </div>
        <div className="actions">
          <Link className="btn" href="/shipments">
            <Icon name="ship" size={15} /> Shipment ledger
          </Link>
          <Link className="btn" href="/air-cargo/integrations">
            <Icon name="globe" size={15} /> Integrations
          </Link>
          <Link className="btn" href="/air-cargo/bookings">
            <Icon name="file" size={15} /> Booking desk
          </Link>
          <Link className="btn btn-primary" href="/air-cargo/awb">
            <Icon name="file" size={15} /> Structured AWB
          </Link>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}
      {message && (
        <div className="alert alert-success" style={{ marginBottom: 12 }}>
          {message}
        </div>
      )}

      {lastBooking && (
        <section
          className="card"
          style={{
            marginBottom: 15,
            border: "1px solid rgba(16, 185, 129, .35)",
          }}
        >
          <div className="page-head" style={{ marginBottom: 10 }}>
            <div>
              <div className="eyebrow">BOOKING WORKFLOW</div>
              <h2 className="card-title">Booking request recorded</h2>
              <p className="card-muted">
                {lastBooking.status === "PENDING_PROVIDER"
                  ? "The request was submitted to the configured airline provider and is awaiting its response."
                  : lastBooking.status === "CONFIRMED"
                    ? "The provider returned a confirmation. Continue with AWB and shipment execution."
                    : "The request is stored in the AAL booking register. It is not an airline confirmation unless a live provider returned one."}
              </p>
            </div>
            <span
              className={`status ${lastBooking.status === "CONFIRMED" ? "status-success" : "status-warning"}`}
            >
              {lastBooking.status.replaceAll("_", " ")}
            </span>
          </div>
          <div className="grid grid-4">
            <div>
              <span className="card-muted">Booking ID</span>
              <strong>{lastBooking.id}</strong>
            </div>
            <div>
              <span className="card-muted">Provider</span>
              <strong>{lastBooking.provider || "AAL internal"}</strong>
            </div>
            <div>
              <span className="card-muted">Reference</span>
              <strong>
                {lastBooking.confirmationNumber ||
                  lastBooking.providerReference ||
                  "Pending"}
              </strong>
            </div>
            <div>
              <span className="card-muted">Shipment</span>
              <strong>{lastBooking.shipmentId}</strong>
            </div>
          </div>
          <div className="actions" style={{ marginTop: 12 }}>
            <Link className="btn btn-primary" href="/air-cargo/bookings">
              Open booking desk
            </Link>
            <Link className="btn" href={`/shipments/${lastBooking.shipmentId}`}>
              Open shipment
            </Link>
            <button className="btn" onClick={() => setLastBooking(null)}>
              Dismiss
            </button>
          </div>
        </section>
      )}

      <section className="card" style={{ padding: 20 }}>
        <div className="grid grid-4">
          <div className="field">
            <label>Origin airport</label>
            <input
              value={origin}
              onChange={(e) => setOrigin(e.target.value.toUpperCase())}
              maxLength={3}
              placeholder="KGL"
            />
          </div>
          <div className="field">
            <label>Destination airport</label>
            <input
              value={destination}
              onChange={(e) => setDestination(e.target.value.toUpperCase())}
              maxLength={3}
              placeholder="AMS"
            />
          </div>
          <div className="field">
            <label>Chargeable weight (kg)</label>
            <input
              type="number"
              min="0.1"
              step="0.001"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Departure date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        </div>
        <div
          style={{ display: "flex", justifyContent: "flex-end", marginTop: 13 }}
        >
          <button
            className="btn btn-primary"
            onClick={search}
            disabled={loading}
          >
            <Icon name="search" size={15} />{" "}
            {loading ? "Searching…" : "Search capacity"}
          </button>
        </div>
      </section>

      <section className="card airline-network-card" style={{ marginTop: 15 }}>
        <div className="page-head" style={{ marginBottom: 12 }}>
          <div>
            <div className="eyebrow">AIRLINE NETWORK</div>
            <h2 className="card-title">Carrier network</h2>
            <div className="card-muted">
              A compact operational directory. Only carriers returned by a live
              provider search are treated as live capacity; the catalogue is
              reference data.
            </div>
          </div>
          <div className="actions">
            <span className="status status-neutral">
              {airlineDirectory?.airlines.length ?? 0} carriers
            </span>
            <Link className="btn" href="/air-cargo/integrations">
              Manage connectivity
            </Link>
          </div>
        </div>

        <div className="airline-network-toolbar">
          <div className="airline-network-metrics">
            <div>
              <strong>{liveCarrierCodes.size}</strong>
              <span>Live in current search</span>
            </div>
            <div>
              <strong>{airlineDirectory?.liveBookingProviders ?? 0}</strong>
              <span>Bookable providers</span>
            </div>
            <div>
              <strong>{airlineDirectory?.liveTrackingProviders ?? 0}</strong>
              <span>Tracking providers</span>
            </div>
          </div>
          <input
            className="input airline-network-search"
            aria-label="Search airline directory"
            value={airlineFilter}
            onChange={(e) => setAirlineFilter(e.target.value)}
            placeholder="Search carrier, code or country"
          />
        </div>

        <div className="airline-mini-grid">
          {filteredAirlines.slice(0, 6).map((airline) => {
            const status = airlineConnectionLabel(airline);
            const live = status === "LIVE ON THIS SEARCH";
            return (
              <div className="airline-mini" key={airline.iataCode}>
                <div className="airline-mini-code">{airline.iataCode}</div>
                <div className="airline-mini-main">
                  <strong>{airline.name}</strong>
                  <span>{airline.cargoBrand}</span>
                </div>
                <span
                  className={`status ${live ? "status-success" : "status-neutral"}`}
                >
                  {live
                    ? "LIVE"
                    : status === "NETWORK PROVIDER READY"
                      ? "NETWORK"
                      : status === "TRACKING READY"
                        ? "TRACKING"
                        : status === "DIRECT SEARCH READY"
                          ? "SEARCH"
                          : "CATALOG"}
                </span>
              </div>
            );
          })}
          {!filteredAirlines.length && (
            <div className="empty" style={{ gridColumn: "1/-1" }}>
              No airline matches the current search.
            </div>
          )}
        </div>
        {filteredAirlines.length > 9 && (
          <div className="airline-network-footer">
            <span>
              {filteredAirlines.length - 6} more carriers are available in the
              full directory.
            </span>
            <Link href="/air-cargo/integrations">
              Open Integration Center →
            </Link>
          </div>
        )}
      </section>

      <div className="grid grid-3" style={{ marginTop: 15 }}>
        <section className="card" style={{ gridColumn: "span 2" }}>
          <div className="page-head" style={{ marginBottom: 10 }}>
            <div>
              <h2 className="card-title">Carrier options</h2>
              <div className="card-muted">
                {liveSearchConfigured
                  ? `Live ${Array.isArray(integrationHealth?.liveSearchProviders) ? integrationHealth.liveSearchProviders.join(" · ") : String(integrationHealth?.provider || "airline")} availability`
                  : "Live airline provider not connected; AAL planning remains available."}
              </div>
              {!liveSearchConfigured &&
                Array.isArray(integrationHealth?.providers) && (
                  <div
                    className="alert"
                    role="status"
                    style={{ marginTop: 10 }}
                  >
                    <strong>Live search configuration</strong>
                    {(
                      integrationHealth.providers as Array<{
                        code?: string;
                        configurationIssues?: string[];
                        configured?: boolean;
                      }>
                    )
                      .filter(
                        (provider) =>
                          provider.code === "CARGOAI" &&
                          Array.isArray(provider.configurationIssues) &&
                          provider.configurationIssues.length > 0,
                      )
                      .flatMap((provider) => provider.configurationIssues || [])
                      .map((issue, index) => (
                        <div key={`${index}-${issue}`}>{issue}</div>
                      ))}
                    <small>
                      After changing Render environment variables, confirm the
                      latest deploy has restarted and use “Test active provider”
                      to verify real provider connectivity.
                    </small>
                  </div>
                )}
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span
                className={`status ${planningFlight && !flights.length ? "status-neutral" : "status-success"}`}
              >
                {providerVerification?.status === "CONNECTED"
                  ? "AIRLINE VERIFIED"
                  : liveSearchConfigured
                    ? "LIVE PROVIDER CONFIGURED"
                    : planningFlight && !flights.length
                      ? "AAL planning mode"
                      : "Internal capacity"}
              </span>
              {liveSearchConfigured && (
                <>
                  <button
                    className="btn"
                    onClick={verifyProvider}
                    disabled={verifyingProvider || verifyingAllProviders}
                  >
                    {verifyingProvider ? "Testing…" : "Test active provider"}
                  </button>
                  <button
                    className="btn"
                    onClick={verifyAllProviders}
                    disabled={verifyingProvider || verifyingAllProviders}
                  >
                    {verifyingAllProviders
                      ? "Testing airlines…"
                      : "Test connected airlines"}
                  </button>
                </>
              )}
            </div>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Carrier</th>
                  <th>Flight</th>
                  <th>Departure</th>
                  <th>Arrival</th>
                  <th>Available</th>
                  <th>Provider</th>
                  <th>Source</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {displayFlights.map((flight) => (
                  <tr
                    key={flight.id}
                    style={{
                      background:
                        selected?.id === flight.id ? "#f5f9ff" : undefined,
                    }}
                  >
                    <td>
                      <strong>
                        {flight.carrierName || flight.carrierCode}
                      </strong>
                    </td>
                    <td>{flight.flightNumber}</td>
                    <td>{text(flight.departure)}</td>
                    <td>{text(flight.arrival)}</td>
                    <td>
                      {flight.source === "AAL_PLANNING"
                        ? "Request only"
                        : flight.bookable
                          ? "Available · bookable"
                          : flight.availableReason ||
                            "Available · not API-bookable"}
                      {flight.totalPrice != null && (
                        <div className="card-muted">
                          {flight.currency || ""}{" "}
                          {flight.totalPrice.toLocaleString()} ·{" "}
                          {flight.rateName || "rate"}
                        </div>
                      )}
                    </td>
                    <td>{flight.providerCode || flight.source || "—"}</td>
                    <td>{flight.source || "—"}</td>
                    <td>
                      <button
                        className={`btn ${selected?.id === flight.id ? "btn-primary" : ""}`}
                        disabled={
                          flight.source !== "AAL_PLANNING" &&
                          flight.bookable === false
                        }
                        onClick={() => setSelected(flight)}
                      >
                        {selected?.id === flight.id ? "Selected" : "Select"}
                      </button>
                    </td>
                  </tr>
                ))}
                {!displayFlights.length && (
                  <tr>
                    <td colSpan={8} className="empty">
                      Search a lane and date, or assign a flight number and
                      schedule to an air shipment.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {Array.isArray(providerVerificationAll?.providers) && (
            <div className="grid grid-3" style={{ marginTop: 10 }}>
              {(
                providerVerificationAll.providers as Array<
                  Record<string, unknown>
                >
              ).map((row) => (
                <div className="quick" key={String(row.provider)}>
                  <strong>{String(row.provider)}</strong>
                  <span>{String(row.status || "UNKNOWN")}</span>
                  {row.latencyMs != null && (
                    <div className="card-muted">
                      {String(row.latencyMs)} ms · {String(row.offerCount ?? 0)}{" "}
                      offers
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <h2 className="card-title">
            {bookingFlight?.source === "AAL_PLANNING"
              ? "Create booking request"
              : "Secure this capacity"}
          </h2>
          <div className="card-muted" style={{ margin: "4px 0 12px" }}>
            {bookingFlight?.source === "AAL_PLANNING"
              ? "Creates an auditable shipment-linked request in the AAL Operations Booking Queue. It does not claim airline capacity or contact a carrier until a live provider is configured."
              : "The server reserves capacity transactionally and enforces the idempotency key."}
          </div>
          <div className="field">
            <label>Shipment</label>
            <select
              value={shipmentId}
              onChange={(e) => setShipmentId(e.target.value)}
            >
              <option value="">Select shipment</option>
              {shipments.map((shipment) => (
                <option value={shipment.id} key={shipment.id}>
                  {shipment.referenceCode} · {shipment.clientName || "Client"}
                </option>
              ))}
            </select>
          </div>
          {selectedShipment && (
            <div className="quick" style={{ marginTop: 12 }}>
              <strong>{selectedShipment.referenceCode}</strong>
              <span>{selectedShipment.clientName || "Client"}</span>
            </div>
          )}
          {bookingFlight && (
            <div
              style={{
                marginTop: 12,
                padding: 12,
                borderRadius: 9,
                background: "#f8fafc",
                border: "1px solid var(--line)",
                fontSize: 11,
              }}
            >
              <strong>
                {bookingFlight.carrierName} {bookingFlight.flightNumber}
              </strong>
              <div className="card-muted" style={{ marginTop: 4 }}>
                {bookingFlight.origin} → {bookingFlight.destination}
              </div>
              <div className="card-muted">
                {bookingFlight.source === "AAL_PLANNING"
                  ? "AAL planning request — no external airline capacity is being claimed."
                  : bookingFlight.bookable
                    ? `Live airline option · ${bookingFlight.currency || ""} ${bookingFlight.totalPrice?.toLocaleString() || "price unavailable"}`
                    : bookingFlight.availableReason ||
                      "This option is not bookable through the connected provider."}
              </div>
            </div>
          )}
          <button
            className="btn btn-primary"
            style={{ width: "100%", justifyContent: "center", marginTop: 12 }}
            disabled={
              !bookingFlight ||
              !shipmentId ||
              booking ||
              (bookingFlight.source !== "AAL_PLANNING" &&
                bookingFlight.bookable === false)
            }
            onClick={book}
          >
            <Icon name="plane" size={15} />{" "}
            {booking
              ? "Submitting…"
              : bookingFlight?.source === "AAL_PLANNING"
                ? "Send to AAL booking queue"
                : "Book with connected airline"}
          </button>
          <Link
            className="btn"
            style={{ width: "100%", justifyContent: "center", marginTop: 8 }}
            href="/air-cargo/bookings"
          >
            Open booking desk & queue
          </Link>
          {lastBooking &&
            (lastBooking.status === "REQUESTED" ||
              lastBooking.provider === "AAL_OPERATIONS_QUEUE") && (
              <div className="airline-booking-route-note">
                <strong>Next step</strong>
                <span>
                  This request is visible in{" "}
                  <Link href="/air-cargo/bookings">Airline Booking Desk</Link>{" "}
                  for operations follow-up. Configure CargoAi or a direct
                  airline contract to enable automatic carrier submission.
                </span>
              </div>
            )}
        </section>
      </div>

      <section className="card" style={{ marginTop: 15 }}>
        <div className="page-head" style={{ marginBottom: 8 }}>
          <div>
            <h2 className="card-title">Recommended routes</h2>
            <div className="card-muted">
              Direct and one-connection options scored by transit time, capacity
              scarcity and connection penalty.
            </div>
          </div>
          <span className="status status-neutral">Decision support</span>
        </div>
        <div className="grid grid-3">
          {routes.slice(0, 6).map((route) => (
            <div
              className="quick"
              key={`${route.flightId}-${route.flightNumber}`}
            >
              <span>{route.carrierName || route.carrierCode}</span>
              <strong>{route.flightNumber}</strong>
              <div className="card-muted" style={{ marginTop: 5 }}>
                {route.origin} → {route.destination}
              </div>
              <div className="card-muted">
                Score {route.score.toFixed(1)} · Capacity{" "}
                {route.availableCapacityKg.toLocaleString()} kg
              </div>
            </div>
          ))}
          {!routes.length && (
            <div className="empty" style={{ gridColumn: "1/-1" }}>
              {optimizing ? "Finding recommended routes…" : "Route recommendations appear after a search."}
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-2" style={{ marginTop: 15 }}>
        <section className="card">
          <div className="page-head" style={{ marginBottom: 8 }}>
            <div>
              <h2 className="card-title">Airline bookings</h2>
              <div className="card-muted">
                Confirmed references, amendments and cancellations remain linked
                to the shipment.
              </div>
            </div>
            <span
              className={`status ${externalConfigured ? "status-success" : "status-neutral"}`}
            >
              {externalConfigured
                ? `LIVE · ${String(integrationHealth?.provider || "PROVIDER")}`
                : "NOT CONNECTED"}
            </span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Flight</th>
                  <th>Status</th>
                  <th>Reference</th>
                  <th>Weight</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {bookings.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.flightNumber}</strong>
                      <div className="card-muted">
                        {row.serviceLevel || "STANDARD"}
                      </div>
                    </td>
                    <td>{row.status}</td>
                    <td>
                      {row.confirmationNumber || row.providerReference || "—"}
                    </td>
                    <td>{row.confirmedWeightKg ?? row.requestedWeightKg} kg</td>
                    <td>
                      <button
                        className="btn"
                        disabled={row.status === "CANCELLED"}
                        onClick={() => cancelBooking(row)}
                      >
                        Cancel
                      </button>
                    </td>
                  </tr>
                ))}
                {!bookings.length && (
                  <tr>
                    <td colSpan={5} className="empty">
                      No airline bookings yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card">
          <div className="page-head" style={{ marginBottom: 8 }}>
            <div>
              <h2 className="card-title">Real-time ETA</h2>
              <div className="card-muted">
                Provider changes are preserved as an auditable timeline.
              </div>
            </div>
            <button className="btn btn-primary" onClick={refreshShipmentEta}>
              Refresh
            </button>
          </div>
          <div className="metric-row">
            <span>Provider</span>
            <strong>
              {integrationHealth?.mode === "INTERNAL_AAL"
                ? "AAL internal planning"
                : String(integrationHealth?.provider || "Not configured")}
            </strong>
          </div>
          <div className="metric-row">
            <span>
              {integrationHealth?.mode === "INTERNAL_AAL"
                ? "External integration"
                : "Failed integration attempts"}
            </span>
            <strong>
              {integrationHealth?.mode === "INTERNAL_AAL"
                ? "Not configured"
                : String(
                    (
                      integrationHealth?.attempts as
                        | Record<string, unknown>
                        | undefined
                    )?.failed ?? 0,
                  )}
            </strong>
          </div>
          <div
            className="quick"
            style={{
              marginTop: 12,
              borderColor:
                integrationHealth?.mode === "INTERNAL_AAL"
                  ? "var(--aal-line)"
                  : "var(--line)",
              background: "var(--aal-panel-soft)",
            }}
          >
            <strong>Integration status</strong>
            <span>
              {integrationHealth?.mode === "INTERNAL_AAL"
                ? "AAL internal planning is operational. Configure an airline provider to enable live schedules, capacity, booking and flight-status synchronization."
                : "External airline integration is connected."}
            </span>
          </div>
          <div style={{ marginTop: 12 }}>
            {etaHistory.slice(0, 6).map((event, index) => (
              <div
                className="quick"
                key={`${String(event.id)}-${index}`}
                style={{ marginTop: 7 }}
              >
                <strong>
                  {String(event.reason || event.flightStatus || "UPDATE")}
                </strong>
                <span>{String(event.newEta || "No ETA")}</span>
                <span className="card-muted">
                  {String(event.source)} · {String(event.observedAt)}
                </span>
              </div>
            ))}
            {!etaHistory.length && selectedShipment && (
              <div
                className="quick"
                style={{
                  marginTop: 7,
                  borderColor: "var(--aal-line)",
                  background: "var(--aal-panel-soft)",
                }}
              >
                <strong>Scheduled ETA</strong>
                <span>
                  {selectedShipment.eta
                    ? new Date(selectedShipment.eta).toLocaleString()
                    : "No ETA has been scheduled for this shipment."}
                </span>
                <span className="card-muted">
                  {selectedShipment.flightNumber
                    ? `Flight ${selectedShipment.flightNumber}`
                    : "Assign a flight number on the shipment record."}
                </span>
              </div>
            )}
            {!etaHistory.length && !selectedShipment && (
              <div className="empty">
                Select an air shipment to view its scheduled ETA and refresh
                live status.
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
