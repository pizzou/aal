package com.logiplatform;

import com.logiplatform.dto.ShipmentDtos.ShipmentResponse;
import com.logiplatform.model.*;
import java.math.BigDecimal;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ShipmentInvoiceViewTest {
    @Test
    void paidInvoiceOverridesStaleCollectionFieldsWithoutChangingShipmentPricing() {
        Shipment shipment = mock(Shipment.class);
        CommercialInvoice invoice = mock(CommercialInvoice.class);
        UUID tenant = UUID.randomUUID(), id = UUID.randomUUID();
        when(shipment.getTenantId()).thenReturn(tenant);
        when(shipment.getId()).thenReturn(id);
        when(shipment.getStatus()).thenReturn(ShipmentStatus.DELIVERED);
        when(shipment.getTransportMode()).thenReturn(TransportMode.AIR);
        when(shipment.getTrackingToken()).thenReturn(UUID.randomUUID());
        when(shipment.getAmountBilledToClient()).thenReturn(BigDecimal.TEN);
        when(shipment.getAmountRemaining()).thenReturn(BigDecimal.TEN);
        when(invoice.getTenantId()).thenReturn(tenant);
        when(invoice.getShipmentId()).thenReturn(id);
        when(invoice.getAmountPaid()).thenReturn(new BigDecimal("11.80"));
        when(invoice.getBalance()).thenReturn(BigDecimal.ZERO);
        when(invoice.getStatus()).thenReturn("Paid");
        when(invoice.getInvoiceNo()).thenReturn("TEST-1");

        var row = ShipmentResponse.from(shipment, invoice);
        assertEquals("Paid", row.paymentStatus());
        assertEquals("TEST-1", row.invoiceNo());
        assertEquals(BigDecimal.TEN, row.amountBilledToClient());
        assertEquals(new BigDecimal("11.80"), row.amountPaidByClient());
        assertEquals(BigDecimal.ZERO, row.amountRemaining());
        assertEquals(BigDecimal.TEN, ShipmentResponse.from(shipment).amountRemaining());
        when(invoice.getTenantId()).thenReturn(UUID.randomUUID());
        assertThrows(IllegalArgumentException.class, () -> ShipmentResponse.from(shipment, invoice));
    }
}
