package com.tomatolive.location;

import jakarta.validation.Validation;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class LocationSettingsTest {
    @Test
    void strictCutoffUsesServerMilliseconds() {
        var settings = new LocationSettings(60, 15, 5);
        assertThat(settings.fresh(100000, 40001)).isTrue();
        assertThat(settings.fresh(100000, 40000)).isFalse();
        assertThat(settings.fresh(100000, 39999)).isFalse();
        assertThat(settings.fresh(100000, 100001)).isFalse();
        assertThat(new LocationSettings(5, 1, 1).fresh(100000, 95000)).isFalse();
    }

    @Test
    void settingsAreBounded() {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();
            assertThat(validator.validate(new LocationSettings(0, -1, 0))).hasSize(3);
            assertThat(validator.validate(new LocationSettings(3601, 3601, 101))).hasSize(3);
            assertThat(validator.validate(new LocationSettings(60, 15, 5))).isEmpty();
        }
    }
}
