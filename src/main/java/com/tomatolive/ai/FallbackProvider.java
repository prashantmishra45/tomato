package com.tomatolive.ai;

import java.util.Locale;

final class FallbackProvider implements AiProvider {
    @Override
    public Selection select(String question, Tools tools) {
        String normalized = question.toLowerCase(Locale.ROOT);
        Focus focus = normalized.contains("late") || normalized.contains("delay") || normalized.contains("why")
                ? Focus.DELAY : normalized.contains("eta") || normalized.contains("when") || normalized.contains("how long")
                ? Focus.ETA : Focus.STATUS;
        return new Selection(focus, Mode.FALLBACK);
    }
}
