package com.tomatolive.ai;

import java.io.IOException;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.util.List;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Flow;

/** Caps buffered response bytes and cancels the HTTP body at the first oversized batch. */
final class BoundedBodySubscriber implements HttpResponse.BodySubscriber<byte[]> {
    private final HttpResponse.BodySubscriber<byte[]> delegate = HttpResponse.BodySubscribers.ofByteArray();
    private int remaining;
    private Flow.Subscription subscription;
    private boolean done;

    BoundedBodySubscriber(int limit) { remaining = limit; }

    @Override public CompletionStage<byte[]> getBody() { return delegate.getBody(); }

    @Override public void onSubscribe(Flow.Subscription value) {
        subscription = value;
        delegate.onSubscribe(value);
    }

    @Override public void onNext(List<ByteBuffer> batch) {
        if (done) return;
        for (ByteBuffer buffer : batch) {
            if (buffer.remaining() > remaining) {
                subscription.cancel();
                onError(new IOException("Provider response exceeds size limit"));
                return;
            }
            remaining -= buffer.remaining();
        }
        delegate.onNext(batch);
    }

    @Override public void onError(Throwable error) {
        if (done) return;
        done = true;
        delegate.onError(error);
    }

    @Override public void onComplete() {
        if (done) return;
        done = true;
        delegate.onComplete();
    }
}
