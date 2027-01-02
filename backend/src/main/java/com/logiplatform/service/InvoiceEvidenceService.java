package com.logiplatform.service;

import com.logiplatform.tenancy.TenantContext;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
public class InvoiceEvidenceService {
    private final JdbcTemplate db;
    private final DocumentSecurityService scanner;

    public InvoiceEvidenceService(@Qualifier("tenantJdbcTemplate") JdbcTemplate db, DocumentSecurityService scanner) {
        this.db = db;
        this.scanner = scanner;
    }

    public record Evidence(UUID id, String filename, String reference, long bytes, Instant createdAt) {}
    public record Download(String filename, String mime, byte[] content) {}

    private UUID tenant(UUID invoiceId) {
        UUID tenant = TenantContext.getTenantId();
        if (tenant == null || !Boolean.TRUE.equals(db.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM commercial_invoices WHERE tenant_id=? AND id=?)",
                Boolean.class, tenant, invoiceId)))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Invoice not found");
        return tenant;
    }

    @Transactional
    public void attach(UUID invoiceId, String reference, MultipartFile file, UUID actor) {
        UUID tenant = tenant(invoiceId);
        if (reference == null || reference.isBlank() || reference.length() > 255 || reference.chars().anyMatch(Character::isISOControl))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Provide a document reference of 1 to 255 characters");
        if (file.isEmpty() || file.getSize() > 8388608)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a non-empty file up to 8 MB");
        byte[] content;
        try {
            content = file.getBytes();
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Cannot read document", e);
        }
        String mime = file.getContentType();
        if (mime == null || !PodEvidenceService.matchesSignature(content, mime))
            throw new ResponseStatusException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "Choose a PDF, PNG or JPEG");
        scanner.requireCleanEvidence(content);
        String extension = switch (mime) {
            case "image/png" -> ".png";
            case "image/jpeg" -> ".jpg";
            default -> ".pdf";
        };
        String name = PodEvidenceService.safeFilename(file.getOriginalFilename()).replaceFirst("\\.[^.]*$", "") + extension;
        String checksum = PodEvidenceService.checksum(content);
        int inserted = db.update("""
                INSERT INTO invoice_evidence_files
                    (tenant_id,invoice_id,uploaded_by,reference,filename,mime_type,size_bytes,checksum_sha256,content)
                VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (tenant_id,invoice_id,checksum_sha256) DO NOTHING
                """, tenant, invoiceId, actor, reference.trim(), name, mime, content.length, checksum, content);
        if (inserted == 0 && !reference.trim().equals(db.queryForObject("""
                SELECT reference FROM invoice_evidence_files WHERE tenant_id=? AND invoice_id=? AND checksum_sha256=?
                """, String.class, tenant, invoiceId, checksum)))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This file is already saved under another reference");
    }

    @Transactional(readOnly = true)
    public List<Evidence> list(UUID invoiceId) {
        return db.query("""
                SELECT id,filename,reference,size_bytes,created_at FROM invoice_evidence_files
                WHERE tenant_id=? AND invoice_id=? ORDER BY created_at DESC
                """, (rs, i) -> new Evidence(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                rs.getLong(4), rs.getTimestamp(5).toInstant()), tenant(invoiceId), invoiceId);
    }

    @Transactional(readOnly = true)
    public Download download(UUID invoiceId, UUID id) {
        return db.query("""
                SELECT filename,mime_type,content FROM invoice_evidence_files WHERE tenant_id=? AND invoice_id=? AND id=?
                """, (rs, i) -> new Download(rs.getString(1), rs.getString(2), rs.getBytes(3)),
                tenant(invoiceId), invoiceId, id).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Document not found"));
    }
}
