package com.tomatolive.ai;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;

class GroqProviderTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private HttpServer server;
    private URI endpoint;

    @BeforeEach void listen() throws Exception {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        endpoint = URI.create("http://localhost:" + server.getAddress().getPort() + "/");
    }
    @AfterEach void close() { server.stop(0); }

    private GroqProvider groq(int timeout, int max) {
        return new GroqProvider(new AiSettings(AiSettings.Provider.GROQ, "local-test-key", "test-model",
                timeout, max, 64), mapper, new SimpleMeterRegistry(), endpoint);
    }

    private Map<String, Object> call(String id, String name, String args) {
        return Map.of("id", id, "type", "function", "function", Map.of("name", name, "arguments", args));
    }

    private byte[] response(Map<String, ?> message) throws Exception {
        return mapper.writeValueAsBytes(Map.of("choices", List.of(Map.of("message", message))));
    }

    @Test void runsStructuredToolsAndSendsOnlyTheirResultsBack() throws Exception {
        byte[] first = response(Map.of("tool_calls", List.of(call("a", "get_order_status", "{}"),
                call("b", "get_delivery_eta", "{}"))));
        byte[] second = response(Map.of("content", "{\"focus\":\"ETA\"}"));
        var requests = new java.util.concurrent.CopyOnWriteArrayList<String>();
        server.createContext("/", exchange -> {
            requests.add(new String(exchange.getRequestBody().readAllBytes(), UTF_8));
            byte[] body = requests.size() == 1 ? first : second;
            exchange.sendResponseHeaders(200, body.length);
            try (var output = exchange.getResponseBody()) { output.write(body); }
        });
        server.start();
        var calls = new ArrayList<String>();
        var selected = groq(5, 4).select("When?", (name, args) -> {
            assertThat(args.isObject() && args.isEmpty()).isTrue();
            calls.add(name);
            return name.equals("get_delivery_eta") ? Map.of("eta_seconds", 123) : Map.of("status", "READY");
        });
        assertThat(selected).isEqualTo(new AiProvider.Selection(AiProvider.Focus.ETA, AiProvider.Mode.GROQ));
        assertThat(calls).containsExactly("get_order_status", "get_delivery_eta");
        var outgoing = mapper.readTree(requests.get(1));
        assertThat(outgoing.path("tool_choice").asText()).isEqualTo("none");
        assertThat(outgoing.at("/response_format/type").asText()).isEqualTo("json_object");
        assertThat(outgoing.at("/messages/4/content").asText()).contains("123");
    }

    @Test void rejectsProhibitedOrOverBudgetCallsAndUnverifiedText() throws Exception {
        var replies = new ArrayDeque<byte[]>();
        replies.add(response(Map.of("tool_calls", List.of(call("a", "execute_sql", "{}")))));
        replies.add(response(Map.of("tool_calls", List.of(call("a", "get_order_status", "{}"), call("b","get_delivery_eta","{}")))));
        replies.add(response(Map.of("tool_calls", List.of(call("a", "get_order_status", "{\"order_id\":\"other\"}")))));
        replies.add(response(Map.of("content", "Your rider is stuck in traffic.")));
        server.createContext("/", exchange -> {
            byte[] body = replies.remove();
            exchange.sendResponseHeaders(200, body.length);
            try (var output = exchange.getResponseBody()) { output.write(body); }
        });
        server.start();
        var calls = new AtomicInteger();
        var provider = groq(5,1);
        for (int i = 0; i < 4; i++) {
            assertThat(provider.select("Why is it late?", (name, args) -> {
                calls.incrementAndGet();
                if (!args.isEmpty()) throw new IllegalArgumentException();
                return Map.of();
            }).mode()).isEqualTo(AiProvider.Mode.FALLBACK);
        }
        assertThat(calls).hasValue(1);
    }

    @Test void timesOutAndHandlesProviderRateLimit() {
        var count = new AtomicInteger();
        server.createContext("/", exchange -> {
            if (count.incrementAndGet() == 1) {
                try { Thread.sleep(1400); } catch (InterruptedException ex) { Thread.currentThread().interrupt(); }
            }
            exchange.sendResponseHeaders(429, -1);
            exchange.close();
        });
        server.start();
        for (int i = 0; i < 2; i++) assertThat(groq(1,2).select("Where?", (name, args) -> Map.of()).mode())
                .isEqualTo(AiProvider.Mode.FALLBACK);
        assertThat(count).hasValue(2);
    }

    @Test void fallsBackOnOversizedChunkedProviderResponse() {
        server.createContext("/", exchange -> {
            exchange.sendResponseHeaders(200, 0);
            try (var output = exchange.getResponseBody()) {
                byte[] chunk = new byte[4096];
                for (int i = 0; i < 20; i++) {
                    output.write(chunk);
                    output.flush();
                }
            } catch (java.io.IOException ignored) {
                // The client can cancel the chunked response before the server finishes writing it.
            }
        });
        server.start();
        assertThat(groq(5, 2).select("Where?", (name, args) -> {
            throw new AssertionError("Invalid response must not execute a tool");
        }).mode()).isEqualTo(AiProvider.Mode.FALLBACK);
    }

    @Test void disabledOrMissingKeyChoosesDeterministicProvider() {
        var settings = new AiSettings(AiSettings.Provider.GROQ, "", "test-model", 5, 2, 64);
        assertThat(new AiConfig().aiProvider(settings, mapper, new SimpleMeterRegistry())
                .select("Why is it late?", (name, args) -> Map.of()))
                .isEqualTo(new AiProvider.Selection(AiProvider.Focus.DELAY, AiProvider.Mode.FALLBACK));
    }
}
