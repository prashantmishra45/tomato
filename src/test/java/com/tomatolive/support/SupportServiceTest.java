package com.tomatolive.support;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tomatolive.ai.AiProvider;
import com.tomatolive.order.*;
import com.tomatolive.tracking.*;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import java.time.*;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class SupportServiceTest {
    private final TrackingService tracking = mock(TrackingService.class);
    private final UUID order = UUID.randomUUID();
    private final UUID owner = UUID.randomUUID();
    private final DelayClassifier classifier = new DelayClassifier(30, 15, 45);

    private TrackingSnapshot facts(OrderStatus state, String dispatch, int minutes) {
        Instant now = Instant.now();
        return new TrackingSnapshot(order, state, PaymentStatus.SUCCEEDED, null, null, null, null,
                null, null, null, now, dispatch, now.minus(Duration.ofMinutes(minutes)));
    }

    @Test void unauthorizedRequestsNeverReachProvider() {
        var provider = mock(AiProvider.class);
        when(tracking.current(owner, order)).thenThrow(new ResponseStatusException(HttpStatus.FORBIDDEN));
        var support = new SupportService(tracking, classifier, provider, new SimpleMeterRegistry());
        assertThatThrownBy(() -> support.ask(owner, order, "Where?")).isInstanceOf(ResponseStatusException.class);
        verifyNoInteractions(provider);
    }

    @Test void toolScopeRejectsArgumentsAndMutationAndReturnsOnlyRealBackendFacts() throws Exception {
        when(tracking.current(owner, order)).thenReturn(facts(OrderStatus.READY, "WAITING", 2));
        var mapper = new ObjectMapper();
        var empty = mapper.createObjectNode();
        var foreign = mapper.createObjectNode().put("order_id", UUID.randomUUID().toString());
        AiProvider provider = (question, tools) -> {
            assertThatIllegalArgumentException().isThrownBy(() -> tools.execute("get_order_status", foreign));
            assertThatIllegalArgumentException().isThrownBy(() -> tools.execute("mark_delivered", empty));
            assertThat(tools.execute("get_order_status", empty).get("status")).isEqualTo(OrderStatus.READY);
            assertThat(tools.execute("get_delivery_eta", empty).get("eta_seconds")).isNull();
            return new AiProvider.Selection(AiProvider.Focus.ETA, AiProvider.Mode.GROQ);
        };
        var answer = new SupportService(tracking, classifier, provider, new SimpleMeterRegistry()).ask(owner, order, "When?");
        assertThat(answer.answer()).contains("ETA is unavailable", "ready at the restaurant");
        assertThat(answer.delayCategory()).isEqualTo(DelayClassifier.Category.AWAITING_RIDER);
        verify(tracking).current(owner, order);
        verifyNoMoreInteractions(tracking);
    }

    @Test void refreshesOwnerCheckedFactsWhenProviderWaits() {
        when(tracking.current(owner, order)).thenReturn(facts(OrderStatus.READY, "WAITING", 1),
                facts(OrderStatus.DELIVERED, "ASSIGNED", 0));
        AiProvider provider = new AiProvider() {
            @Override public boolean mayWaitForNetwork() { return true; }
            @Override public Selection select(String question, Tools tools) {
                return new Selection(Focus.STATUS, Mode.FALLBACK);
            }
        };
        var answer = new SupportService(tracking, classifier, provider, new SimpleMeterRegistry())
                .ask(owner, order, "Where?");
        assertThat(answer.status()).isEqualTo(OrderStatus.DELIVERED);
        assertThat(answer.answer()).contains("has been delivered");
        assertThat(answer.factsAsOf()).isNotNull();
        assertThat(answer.riderLocation()).isNull();
        verify(tracking, times(2)).current(owner, order);
    }

    @Test void classifiesStageAndOverdueSeparately() {
        assertThat(classifier.classify(facts(OrderStatus.ACCEPTED, null, 2)))
                .isEqualTo(new DelayClassifier.Assessment(DelayClassifier.Category.FOOD_PREPARATION, false));
        assertThat(classifier.classify(facts(OrderStatus.ACCEPTED, null, 31)))
                .isEqualTo(new DelayClassifier.Assessment(DelayClassifier.Category.FOOD_PREPARATION, true));
        assertThat(classifier.classify(facts(OrderStatus.READY, "OFFERED", 0)).category())
                .isEqualTo(DelayClassifier.Category.RIDER_OFFER_PENDING);
        assertThat(classifier.classify(facts(OrderStatus.READY, "FAILED", 0)).category())
                .isEqualTo(DelayClassifier.Category.DISPATCH_FAILURE);
    }
}
