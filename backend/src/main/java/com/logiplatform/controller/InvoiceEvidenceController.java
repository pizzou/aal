package com.logiplatform.controller;

import com.logiplatform.model.CommercialInvoice;
import com.logiplatform.security.TenantPrincipal;
import com.logiplatform.service.InvoiceEvidenceService;
import jakarta.validation.Valid;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/billing")
public class InvoiceEvidenceController {
    private final InvoiceEvidenceService documents;
    private final com.logiplatform.service.BillingService billing;

    public InvoiceEvidenceController(InvoiceEvidenceService documents, com.logiplatform.service.BillingService billing) {
        this.documents = documents;
        this.billing = billing;
    }

    @Transactional
    @PostMapping(value="/shipments/{shipmentId}/invoice/with-document", consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    public CommercialInvoice issue(@PathVariable UUID shipmentId,
            @Valid @RequestPart("invoice") BillingController.BillRequest request,
            @RequestPart("file") MultipartFile file, @AuthenticationPrincipal TenantPrincipal actor) {
        CommercialInvoice invoice = billing.billShipment(shipmentId, request.dueDate(), request.owner(),
                request.taxJurisdictionCode(), request.taxCode(), request.taxTreatment(), request.taxEvidenceReference());
        if (request.taxEvidenceReference() == null || !request.taxEvidenceReference().trim().equals(invoice.getTaxBasisReference()))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Check the issued invoice reference before adding a document");
        documents.attach(invoice.getId(), request.taxEvidenceReference(), file, actor.userId());
        return invoice;
    }

    @PostMapping(value="/invoices/{invoiceId}/documents", consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void add(@PathVariable UUID invoiceId, @RequestParam String reference,
            @RequestPart("file") MultipartFile file, @AuthenticationPrincipal TenantPrincipal actor) {
        documents.attach(invoiceId, reference, file, actor.userId());
    }

    @GetMapping("/invoices/{invoiceId}/documents")
    public List<InvoiceEvidenceService.Evidence> list(@PathVariable UUID invoiceId) {
        return documents.list(invoiceId);
    }

    @GetMapping("/invoices/{invoiceId}/documents/{id}")
    public ResponseEntity<byte[]> download(@PathVariable UUID invoiceId, @PathVariable UUID id) {
        var file = documents.download(invoiceId, id);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .contentType(MediaType.parseMediaType(file.mime()))
                .header("X-Content-Type-Options", "nosniff")
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(file.filename()).build().toString())
                .body(file.content());
    }
}
