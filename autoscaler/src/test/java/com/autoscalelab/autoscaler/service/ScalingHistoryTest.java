package com.autoscalelab.autoscaler.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.autoscalelab.autoscaler.service.ScalingDecision.Action;
import com.autoscalelab.autoscaler.support.TestFixtures;
import com.autoscalelab.autoscaler.support.TestFixtures.FakeCpu;
import com.autoscalelab.autoscaler.support.TestFixtures.FakeSwarm;
import com.autoscalelab.autoscaler.support.TestFixtures.MutableClock;

/** L'historique enregistre les décisions sans changer leur résultat. */
class ScalingHistoryTest {

    private FakeCpu cpu;
    private FakeSwarm swarm;
    private MutableClock clock;
    private ScalingService service;

    @BeforeEach
    void setUp() {
        cpu = new FakeCpu();
        swarm = new FakeSwarm();
        clock = new MutableClock();
        service = new ScalingService(cpu, swarm, TestFixtures.properties(), clock);
    }

    @Test
    void videAuDemarrage() {
        assertThat(service.getHistory(50)).isEmpty();
    }

    @Test
    void laPlusRecenteEnPremier() {
        cpu.value = 90;
        service.evaluateAndScale();              // SCALE UP 1 → 2
        clock.advance(Duration.ofSeconds(15));
        service.evaluateAndScale();              // cooldown
        clock.advance(Duration.ofSeconds(60));
        cpu.value = 10;
        service.evaluateAndScale();              // SCALE DOWN 2 → 1
        cpu.unavailable();
        service.evaluateAndScale();              // erreur métrique

        assertThat(service.getHistory(50))
                .extracting(ScalingDecision::action, ScalingDecision::error)
                .containsExactly(
                        org.assertj.core.groups.Tuple.tuple(Action.NO_ACTION, true),
                        org.assertj.core.groups.Tuple.tuple(Action.SCALE_DOWN, false),
                        org.assertj.core.groups.Tuple.tuple(Action.NO_ACTION, false),
                        org.assertj.core.groups.Tuple.tuple(Action.SCALE_UP, false));
        assertThat(service.getHistory(2)).hasSize(2);
        assertThat(service.getHistory(1).get(0)).isEqualTo(service.getLastDecision().orElseThrow());
        assertThat(swarm.scaleCalls).containsExactly(2, 1);
    }

    @Test
    void tailleLimitee() {
        cpu.value = 50;
        for (int i = 0; i < ScalingService.HISTORY_SIZE + 25; i++) {
            service.evaluateAndScale();
        }

        assertThat(service.getHistory(1000)).hasSize(ScalingService.HISTORY_SIZE);
    }
}
