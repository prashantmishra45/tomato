package com.tomatolive.ai;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.*;
import java.net.URI;

@Configuration
@EnableConfigurationProperties(AiSettings.class)
class AiConfig {
    @Bean
    AiProvider aiProvider(AiSettings settings, ObjectMapper mapper, MeterRegistry metrics) {
        if (settings.provider() != AiSettings.Provider.GROQ || settings.apiKey().isBlank()) return new FallbackProvider();
        return new GroqProvider(settings, mapper, metrics, URI.create("https://api.groq.com/openai/v1/chat/completions"));
    }
}
