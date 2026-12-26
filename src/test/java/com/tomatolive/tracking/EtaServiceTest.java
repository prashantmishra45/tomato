package com.tomatolive.tracking;

import org.junit.jupiter.api.Test;
import static com.tomatolive.order.OrderStatus.*;
import static org.assertj.core.api.Assertions.assertThat;

class EtaServiceTest {
    private final EtaService eta = new EtaService(new TrackingSettings(true,900,10,256,4,5,20,1.3,120));
    private final EtaService.Point origin = new EtaService.Point(0,0);
    private final EtaService.Point east = new EtaService.Point(0,0.01);

    @Test void computesRouteAndPickupBuffer() {
        assertThat(eta.estimate(READY, east, origin, east)).isEqualTo(641);
        assertThat(eta.estimate(PICKED_UP, origin, origin, east)).isEqualTo(261);
        assertThat(eta.estimate(READY, origin, origin, origin)).isEqualTo(120);
        assertThat(eta.estimate(PICKED_UP, east, origin, east)).isZero();
    }

    @Test void missingInvalidAndTerminalEstimatesAreAbsent() {
        assertThat(eta.estimate(READY, null, origin, east)).isNull();
        assertThat(eta.estimate(READY, east, null, east)).isNull();
        assertThat(eta.estimate(PICKED_UP, new EtaService.Point(Double.NaN, 0), origin, east)).isNull();
        assertThat(eta.estimate(DELIVERED, origin, origin, east)).isNull();
        assertThat(eta.estimate(CANCELLED, origin, origin, east)).isNull();
    }
}
