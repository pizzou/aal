package com.logiplatform;

import com.logiplatform.service.DocumentSecurityService;
import com.logiplatform.service.InvoiceEvidenceService;
import com.logiplatform.tenancy.TenantContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class InvoiceEvidenceServiceTest {
    private final UUID tenant = UUID.randomUUID(), invoice = UUID.randomUUID(), user = UUID.randomUUID();
    private final JdbcTemplate db = mock(JdbcTemplate.class);
    private final DocumentSecurityService scanner = mock(DocumentSecurityService.class);
    private final InvoiceEvidenceService documents = new InvoiceEvidenceService(db, scanner);

    @AfterEach void cleanup() { TenantContext.clear(); }

    @Test void crossTenantAccessFailsBeforeContentIsRead() {
        TenantContext.setTenantId(tenant);
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
                () -> documents.download(invoice, UUID.randomUUID())).getStatusCode());
        verify(db).queryForObject(anyString(), eq(Boolean.class), eq(tenant), eq(invoice));
        verifyNoMoreInteractions(db);
    }

    @Test void validationAndScannerFailuresPreventPersistence() {
        TenantContext.setTenantId(tenant);
        when(db.queryForObject(anyString(), eq(Boolean.class), eq(tenant), eq(invoice))).thenReturn(true);
        var invalid = new MockMultipartFile("file", "fake.pdf", "application/pdf", "text".getBytes());
        assertEquals(HttpStatus.UNSUPPORTED_MEDIA_TYPE, assertThrows(ResponseStatusException.class,
                () -> documents.attach(invoice, "PO 15", invalid, user)).getStatusCode());
        var pdf = new MockMultipartFile("file", "order.pdf", "application/pdf", "%PDF-1.7".getBytes());
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
                () -> documents.attach(invoice, " ", pdf, user)).getStatusCode());
        verifyNoInteractions(scanner);
        doThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE)).when(scanner).requireCleanEvidence(any());
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, assertThrows(ResponseStatusException.class,
                () -> documents.attach(invoice, "PO 15", pdf, user)).getStatusCode());
        verify(db, times(3)).queryForObject(anyString(), eq(Boolean.class), eq(tenant), eq(invoice));
        verifyNoMoreInteractions(db);
    }
}
