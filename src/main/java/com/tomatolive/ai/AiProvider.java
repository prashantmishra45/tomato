package com.tomatolive.ai;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.Map;

public interface AiProvider {
    enum Focus { STATUS, ETA, DELAY }
    enum Mode { GROQ, FALLBACK }
    record Selection(Focus focus, Mode mode) {}

    @FunctionalInterface
    interface Tools {
        Map<String, ?> execute(String name, JsonNode arguments);
    }

    default boolean mayWaitForNetwork() { return false; }

    Selection select(String question, Tools tools);
}
