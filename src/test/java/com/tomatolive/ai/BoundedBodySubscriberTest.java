package com.tomatolive.ai;

import org.junit.jupiter.api.Test;
import java.nio.ByteBuffer;
import java.util.List;
import java.util.concurrent.Flow;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

class BoundedBodySubscriberTest {
    @Test void cancelsAtOverflowBeforeServerCompletesBody() {
        var subscription = mock(Flow.Subscription.class);
        var body = new BoundedBodySubscriber(8);
        body.onSubscribe(subscription);
        body.onNext(List.of(ByteBuffer.wrap(new byte[6])));
        assertThat(body.getBody().toCompletableFuture()).isNotDone();
        body.onNext(List.of(ByteBuffer.wrap(new byte[3])));
        verify(subscription).cancel();
        assertThatThrownBy(() -> body.getBody().toCompletableFuture().join())
                .hasRootCauseMessage("Provider response exceeds size limit");
    }

    @Test void exactLimitRemainsReadable() {
        var body = new BoundedBodySubscriber(8);
        body.onSubscribe(mock(Flow.Subscription.class));
        body.onNext(List.of(ByteBuffer.wrap(new byte[3]), ByteBuffer.wrap(new byte[5])));
        body.onComplete();
        assertThat(body.getBody().toCompletableFuture().join()).hasSize(8);
    }
}
