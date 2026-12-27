package com.tomatolive.ai;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class DeploymentConfigTest {
    @Test
    void neonProfileVerifiesServerIdentityAndSelectsGroqFromEnvironment() {
        new ApplicationContextRunner()
                .withInitializer(new ConfigDataApplicationContextInitializer())
                .withPropertyValues("spring.profiles.active=neon", "DB_HOST=db.example.org", "DB_NAME=tomato",
                        "DB_USER=app", "AI_PROVIDER=GROQ", "GROQ_API_KEY=" + UUID.randomUUID())
                .withUserConfiguration(AiConfig.class)
                .withBean(ObjectMapper.class, ObjectMapper::new)
                .withBean(SimpleMeterRegistry.class, SimpleMeterRegistry::new)
                .run(context -> {
                    var env = context.getEnvironment();
                    assertThat(env.getProperty("spring.datasource.url")).isEqualTo(
                            "jdbc:postgresql://db.example.org:5432/tomato?sslmode=verify-full"
                                    + "&sslfactory=org.postgresql.ssl.DefaultJavaSSLFactory");
                    assertThat(env.getProperty("spring.datasource.username")).isEqualTo("app");
                    assertThat(context.getBean(AiProvider.class)).isInstanceOf(GroqProvider.class);
                });
    }
}
