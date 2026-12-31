package com.logiplatform.service;

import static org.junit.jupiter.api.Assertions.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.ArrayList;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

class OperationsEventStreamServiceTest {
    @Test
    void replacingTheOnlyConnectionKeepsTheNewStreamRegistered() {
        var service = new OperationsEventStreamService(60000, 1);
        var tenant = UUID.randomUUID();
        service.subscribe(tenant);
        var current = service.subscribe(tenant);
        assertEquals(List.of(current), streams(service).get(tenant));
    }

    @Test
    void concurrentConnectionsStayWithinTheirTenantLimit() throws Exception {
        var service = new OperationsEventStreamService(60000, 3);
        var tenant = UUID.randomUUID();
        var other = UUID.randomUUID();
        var unaffected = service.subscribe(other);
        try (var executor = Executors.newFixedThreadPool(8)) {
            var pending = new ArrayList<Future<SseEmitter>>();
            for (int i = 0; i < 100; i++) pending.add(executor.submit(() -> service.subscribe(tenant)));
            for (var task : pending) task.get();
        }
        assertEquals(3, streams(service).get(tenant).size());
        assertEquals(List.of(unaffected), streams(service).get(other));
    }

    @SuppressWarnings("unchecked")
    private Map<UUID, List<SseEmitter>> streams(OperationsEventStreamService service) {
        return (Map<UUID, List<SseEmitter>>) ReflectionTestUtils.getField(service, "streams");
    }
}
