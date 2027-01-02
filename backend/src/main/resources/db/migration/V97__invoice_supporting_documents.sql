CREATE TABLE invoice_evidence_files (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id),
    invoice_id UUID NOT NULL REFERENCES commercial_invoices(id),
    uploaded_by UUID NOT NULL,
    reference VARCHAR(255) NOT NULL CHECK (length(trim(reference)) > 0),
    filename VARCHAR(180) NOT NULL,
    mime_type VARCHAR(60) NOT NULL,
    size_bytes BIGINT NOT NULL CHECK (size_bytes BETWEEN 1 AND 8388608),
    checksum_sha256 CHAR(64) NOT NULL,
    content BYTEA NOT NULL,
    scanner_status VARCHAR(20) NOT NULL DEFAULT 'CLEAN' CHECK (scanner_status = 'CLEAN'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, invoice_id, checksum_sha256)
);
CREATE INDEX ix_invoice_evidence_invoice ON invoice_evidence_files (tenant_id, invoice_id, created_at DESC);
ALTER TABLE invoice_evidence_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_evidence_files FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_invoice_evidence_files ON invoice_evidence_files
    USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::uuid);
-- Immutable after clean upload, including for privileged operational roles.
CREATE TRIGGER trg_invoice_evidence_files_append_only
    BEFORE UPDATE OR DELETE ON invoice_evidence_files
    FOR EACH ROW EXECUTE FUNCTION aal_reject_logistics_evidence_mutation();
