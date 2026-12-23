package com.autoscalelab.autoscaler.dashboard;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.autoscalelab.autoscaler.dashboard.DashboardService.Range;
import com.autoscalelab.autoscaler.dashboard.PrometheusReader.Point;
import com.autoscalelab.autoscaler.dashboard.PrometheusReader.Sample;
import com.autoscalelab.autoscaler.service.MetricsUnavailableException;
import com.autoscalelab.autoscaler.service.ScalingService;
import com.autoscalelab.autoscaler.support.TestFixtures;
import com.autoscalelab.autoscaler.support.TestFixtures.FakeCpu;
import com.autoscalelab.autoscaler.support.TestFixtures.FakeSwarm;
import com.autoscalelab.autoscaler.support.TestFixtures.MutableClock;

/** Données du dashboard : lecture seule, états indisponibles explicites, aucun appel Docker. */
class DashboardServiceTest {

    /** Prometheus simulé : réponses préparées par requête PromQL. */
    static class FakePrometheus extends PrometheusReader {
        final Map<String, List<Sample>> vectors = new HashMap<>();
        final List<String> rangeQueries = new ArrayList<>();
        boolean down;

        FakePrometheus() {
            super("http://localhost:1", Duration.ofSeconds(1), Duration.ofSeconds(1));
        }

        @Override
        public List<Sample> query(String promQl) {
            if (down) {
                throw new MetricsUnavailableException("Prometheus injoignable");
            }
            return vectors.getOrDefault(promQl, List.of());
        }

        @Override
        public List<Point> queryRange(String promQl, Instant start, Instant end, Duration step) {
            if (down) {
                throw new MetricsUnavailableException("Prometheus injoignable");
            }
            rangeQueries.add(promQl + " | " + step.toSeconds());
            return List.of(new Point(end.getEpochSecond(), 1));
        }
    }

    private static final String CPU = "avg(test_cpu{service=\"autoscalelab_app\"})";
    private static final String UP = "up{job=\"docker-exporter\"}";
    private static final String CONTAINERS = "docker_container_cpu_percent{service=\"autoscalelab_app\"}";
    private static final String RUNNING = "sum(autoscalelab_exporter_containers{service=\"autoscalelab_app\"})";

    private FakePrometheus prometheus;
    private FakeSwarm swarm;
    private FakeCpu cpu;
    private ScalingService scaling;
    private MutableClock clock;
    private DashboardService dashboard;

    @BeforeEach
    void setUp() {
        prometheus = new FakePrometheus();
        swarm = new FakeSwarm();
        swarm.replicas = 2;
        cpu = new FakeCpu();
        clock = new MutableClock();
        scaling = new ScalingService(cpu, swarm, TestFixtures.properties(), clock);
        dashboard = new DashboardService(prometheus, scaling, swarm, TestFixtures.properties(),
                clock, true, "docker-exporter");
    }

    private static Sample sample(double value, String... labels) {
        Map<String, String> map = new HashMap<>();
        for (int i = 0; i + 1 < labels.length; i += 2) {
            map.put(labels[i], labels[i + 1]);
        }
        return new Sample(map, value);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> section(Map<String, Object> overview, String name) {
        return (Map<String, Object>) overview.get(name);
    }

    @Test
    void toutFonctionne() {
        prometheus.vectors.put(UP, List.of(sample(1)));
        prometheus.vectors.put(CPU, List.of(sample(82.4)));
        prometheus.vectors.put(CONTAINERS, List.of(
                sample(90, "container", "autoscalelab_app.1.a"),
                sample(74.8, "container", "autoscalelab_app.2.b")));
        prometheus.vectors.put(RUNNING, List.of(sample(2)));

        Map<String, Object> o = dashboard.overview();

        assertThat(section(o, "prometheus")).containsEntry("status", "UP");
        assertThat(section(o, "exporter")).containsEntry("status", "UP");
        assertThat(section(o, "cpu")).containsEntry("value", 82.4);
        assertThat((List<?>) section(o, "cpu").get("containers")).hasSize(2);
        assertThat(section(o, "replicas"))
                .containsEntry("running", 2)
                .containsEntry("max", 5)
                .containsEntry("desired", null); // aucun cycle encore
        assertThat(section(o, "autoscaler"))
                .containsEntry("mode", "DOCKER")
                .containsEntry("cpuHigh", 75.0)
                .containsEntry("cpuLow", 30.0)
                .containsEntry("cooldownRemainingSeconds", 0L);
    }

    @Test
    void prometheusArreteEstAfficheCommeIndisponible() {
        prometheus.down = true;

        Map<String, Object> o = dashboard.overview();

        assertThat(section(o, "prometheus")).containsEntry("status", "DOWN").containsKey("error");
        assertThat(section(o, "exporter")).containsEntry("status", "UNKNOWN");
        assertThat(section(o, "cpu")).containsEntry("value", null).containsKey("error");
        assertThat(section(o, "replicas")).containsEntry("running", null).containsKey("runningError");
    }

    @Test
    void exporteurArreteEtMetriqueAbsente() {
        prometheus.vectors.put(UP, List.of(sample(0)));

        Map<String, Object> o = dashboard.overview();

        assertThat(section(o, "prometheus")).containsEntry("status", "UP");
        assertThat(section(o, "exporter")).containsEntry("status", "DOWN");
        assertThat(section(o, "cpu")).containsEntry("value", null)
                .containsEntry("error", "Aucune métrique CPU (exporteur arrêté ?)");
        assertThat(section(o, "replicas")).containsEntry("running", null);
    }

    @Test
    void cibleExporteurAbsenteDeLaConfiguration() {
        Map<String, Object> o = dashboard.overview();

        assertThat(section(o, "exporter")).containsEntry("status", "UNKNOWN");
    }

    @Test
    void reprendLesReplicasEtLeCooldownDuDernierCycle() {
        prometheus.vectors.put(UP, List.of(sample(1)));
        cpu.value = 95;
        scaling.evaluateAndScale(); // SCALE UP 2 → 3
        clock.advance(Duration.ofSeconds(20));

        Map<String, Object> o = dashboard.overview();

        assertThat(section(o, "replicas")).containsEntry("desired", 3);
        assertThat(section(o, "autoscaler")).containsEntry("cooldownRemainingSeconds", 40L);
    }

    @Test
    void leDashboardNAppelleJamaisDocker() {
        prometheus.vectors.put(UP, List.of(sample(1)));
        for (int i = 0; i < 5; i++) {
            dashboard.overview();
            dashboard.history(Range.M15);
        }

        assertThat(swarm.getCalls).isZero();
        assertThat(swarm.scaleCalls).isEmpty();
        assertThat(cpu.calls).isZero();
    }

    @Test
    void historiqueAvecRequetesFixes() {
        Map<String, Object> h = dashboard.history(Range.M15);

        assertThat(h).containsEntry("range", "15m").containsEntry("stepSeconds", 15L);
        assertThat(prometheus.rangeQueries).containsExactly(CPU + " | 15", RUNNING + " | 15");
    }

    @Test
    void historiqueLongResumeChaqueIntervalle() {
        dashboard.history(Range.H24);

        assertThat(prometheus.rangeQueries).containsExactly(
                "avg_over_time((" + CPU + ")[300s:15s]) | 300",
                "max_over_time((" + RUNNING + ")[300s:15s]) | 300");
    }

    @Test
    void historiquePrometheusArreteLeveUneErreur() {
        prometheus.down = true;

        assertThatThrownBy(() -> dashboard.history(Range.H1))
                .isInstanceOf(MetricsUnavailableException.class);
    }

    @Test
    void seulesLesPeriodesPrevuesSontAcceptees() {
        assertThat(Range.parse("6h")).isEqualTo(Range.H6);
        assertThatThrownBy(() -> Range.parse("up)[5y:1s]"))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
