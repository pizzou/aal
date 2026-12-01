package com.logiplatform;

import com.logiplatform.tenancy.TenantContext;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.UUID;

/**
 * Shared tenant bootstrap for integration tests.
 *
 * Production foreign keys intentionally require every tenant-scoped entity to reference
 * an existing row in tenants. Tests therefore provision their synthetic tenant through
 * the raw authentication datasource before entering a tenant-scoped context.
 */
abstract class TenantTestSupport {

    @Autowired
    @Qualifier("authJdbcTemplate")
    private JdbcTemplate authJdbcTemplate;

    protected final void setTenant(UUID tenantId) {
        if (tenantId == null) {
            throw new IllegalArgumentException("tenantId must not be null");
        }

        authJdbcTemplate.update(
                "INSERT INTO tenants (id, name) VALUES (?, ?) ON CONFLICT (id) DO NOTHING",
                tenantId,
                "Test Tenant " + tenantId);

        TenantContext.setTenantId(tenantId);
    }
    protected final String storeScannedPodFixture(UUID shipmentId) {
        UUID id = UUID.randomUUID();
        byte[] content = java.util.Base64.getDecoder().decode(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1cAAAAASUVORK5CYII=");
        authJdbcTemplate.update("""
                INSERT INTO pod_evidence_files
                    (id, tenant_id, shipment_id, filename, mime_type, size_bytes, checksum_sha256, content)
                VALUES (?, ?, ?, 'delivery.png', 'image/png', ?, encode(sha256(?), 'hex'), ?)
                """, id, TenantContext.getTenantId(), shipmentId, content.length, content, content);
        return "/api/operations/pod-evidence/" + id;
    }
}
