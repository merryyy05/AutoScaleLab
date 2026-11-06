package com.autoscalelab.autoscaler.dashboard;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.autoscalelab.autoscaler.client.SimulatedSwarmClient;
import com.autoscalelab.autoscaler.client.SwarmClient;
import com.autoscalelab.autoscaler.config.AutoscalerProperties;
import com.autoscalelab.autoscaler.dashboard.PrometheusReader.Point;
import com.autoscalelab.autoscaler.dashboard.PrometheusReader.Sample;
import com.autoscalelab.autoscaler.service.MetricsUnavailableException;
import com.autoscalelab.autoscaler.service.ScalingDecision;
import com.autoscalelab.autoscaler.service.ScalingService;

/**
 * Données du dashboard web (lecture seule).
 *
 * - Toutes les requêtes PromQL sont fixes, construites ici à partir de la
 *   configuration : le navigateur ne choisit que la période (liste fermée).
 * - Aucun appel Docker : le nombre de réplicas vient de Prometheus (conteneurs
 *   mesurés par l'exporteur) et du dernier cycle de l'AutoScaler.
 * - Rien ici ne modifie les réplicas ni la logique de scaling.
 */
@Service
public class DashboardService {

    /** Périodes autorisées pour l'historique, avec le pas des points. */
    public enum Range {
        M15("15m", Duration.ofMinutes(15), Duration.ofSeconds(15)),
        H1("1h", Duration.ofHours(1), Duration.ofSeconds(15)),
        H6("6h", Duration.ofHours(6), Duration.ofSeconds(60)),
        H24("24h", Duration.ofHours(24), Duration.ofMinutes(5));

        private final String code;
        private final Duration length;
        private final Duration step;

        Range(String code, Duration length, Duration step) {
            this.code = code;
            this.length = length;
            this.step = step;
        }

        public String code() {
            return code;
        }

        public static Range parse(String code) {
            return Arrays.stream(values())
                    .filter(r -> r.code.equals(code))
                    .findFirst()
                    .orElseThrow(() -> new IllegalArgumentException(
                            "Période inconnue : " + code + " (valeurs : 15m, 1h, 6h, 24h)"));
        }
    }

    /** Intervalle de scrape de Prometheus (prometheus.yml). */
    private static final Duration SCRAPE = Duration.ofSeconds(15);

    private final PrometheusReader prometheus;
    private final ScalingService scalingService;
    private final AutoscalerProperties properties;
    private final Clock clock;
    private final boolean simulation;
    private final boolean schedulerEnabled;
    private final String exporterJob;

    private final String containersCpuQuery;
    private final String runningReplicasQuery;
    private final String exporterUpQuery;

    public DashboardService(
            PrometheusReader prometheus,
            ScalingService scalingService,
            SwarmClient swarmClient,
            AutoscalerProperties properties,
            Clock clock,
            @Value("${autoscaler.scheduler.enabled:true}") boolean schedulerEnabled,
            @Value("${dashboard.exporter-job:docker-exporter}") String exporterJob) {

        this.prometheus = prometheus;
        this.scalingService = scalingService;
        this.properties = properties;
        this.clock = clock;
        this.simulation = swarmClient instanceof SimulatedSwarmClient;
        this.schedulerEnabled = schedulerEnabled;
        this.exporterJob = exporterJob;

        String service = properties.serviceName();
        this.containersCpuQuery = "docker_container_cpu_percent{service=\"" + service + "\"}";
        this.runningReplicasQuery = "sum(autoscalelab_exporter_containers{service=\"" + service + "\"})";
        this.exporterUpQuery = "up{job=\"" + exporterJob + "\"}";
    }

    /** Vue d'ensemble : état des composants, CPU, réplicas, configuration. */
    public Map<String, Object> overview() {

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("generatedAt", clock.instant());
        result.put("autoscaler", autoscaler());

        Map<String, Object> prom = new LinkedHashMap<>();
        Map<String, Object> exporter = new LinkedHashMap<>();
        Map<String, Object> cpu = new LinkedHashMap<>();
        Map<String, Object> replicas = new LinkedHashMap<>();

        replicas.put("desired", scalingService.getLastDecision()
                .map(ScalingDecision::replicasAfter).orElse(null));
        replicas.put("running", null);
        replicas.put("min", properties.minReplicas());
        replicas.put("max", properties.maxReplicas());
        cpu.put("value", null);
        cpu.put("containers", List.of());

        // 1. Prometheus et exporteur (une requête suffit à tester les deux)
        List<Sample> up;
        try {
            up = prometheus.query(exporterUpQuery);
            prom.put("status", "UP");
        } catch (MetricsUnavailableException e) {
            prom.put("status", "DOWN");
            prom.put("error", e.getMessage());
            exporter.put("status", "UNKNOWN");
            exporter.put("error", "Prometheus indisponible : état de l'exporteur inconnu");
            cpu.put("error", "Prometheus indisponible");
            replicas.put("runningError", "Prometheus indisponible");
            return assemble(result, prom, exporter, cpu, replicas);
        }

        if (up.isEmpty()) {
            exporter.put("status", "UNKNOWN");
            exporter.put("error", "Cible '" + exporterJob + "' absente de la configuration Prometheus");
        } else if (up.get(0).value() >= 1) {
            exporter.put("status", "UP");
        } else {
            exporter.put("status", "DOWN");
            exporter.put("error", "Prometheus n'arrive pas à lire l'exporteur (port 8000)");
        }

        // 2. CPU moyen (même requête que l'AutoScaler) et CPU par réplica
        try {
            List<Sample> avg = prometheus.query(properties.cpuQuery());
            if (avg.size() == 1) {
                cpu.put("value", avg.get(0).value());
            } else {
                cpu.put("error", avg.isEmpty()
                        ? "Aucune métrique CPU (exporteur arrêté ?)"
                        : "La requête CPU renvoie " + avg.size() + " séries");
            }
            cpu.put("containers", prometheus.query(containersCpuQuery).stream()
                    .map(s -> Map.of(
                            "container", s.labels().getOrDefault("container", "?"),
                            "cpu", s.value()))
                    .toList());

            // 3. Réplicas réellement mesurés
            List<Sample> running = prometheus.query(runningReplicasQuery);
            if (running.isEmpty()) {
                replicas.put("runningError", "Aucune mesure de l'exporteur");
            } else {
                replicas.put("running", (int) Math.round(running.get(0).value()));
            }
        } catch (MetricsUnavailableException e) {
            cpu.putIfAbsent("error", e.getMessage());
            replicas.put("runningError", e.getMessage());
        }

        return assemble(result, prom, exporter, cpu, replicas);
    }

    /** Historique du CPU moyen et du nombre de réplicas mesurés. */
    public Map<String, Object> history(Range range) {

        Instant end = clock.instant();
        Instant start = end.minus(range.length);

        List<Point> cpu = prometheus.queryRange(
                aggregate("avg_over_time", properties.cpuQuery(), range), start, end, range.step);
        List<Point> replicas = prometheus.queryRange(
                aggregate("max_over_time", runningReplicasQuery, range), start, end, range.step);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("range", range.code());
        result.put("stepSeconds", range.step.toSeconds());
        result.put("start", start);
        result.put("end", end);
        result.put("cpu", cpu);
        result.put("replicas", replicas);
        return result;
    }

    /** Avec un pas > scrape, résume chaque intervalle au lieu de prendre un point isolé. */
    static String aggregate(String function, String query, Range range) {
        if (range.step.compareTo(SCRAPE) <= 0) {
            return query;
        }
        return function + "((" + query + ")[" + range.step.toSeconds() + "s:" + SCRAPE.toSeconds() + "s])";
    }

    private Map<String, Object> autoscaler() {
        Map<String, Object> a = new LinkedHashMap<>();
        a.put("status", "UP");
        a.put("mode", simulation ? "SIMULATION" : "DOCKER");
        a.put("service", properties.serviceName());
        a.put("cpuHigh", properties.cpuHigh());
        a.put("cpuLow", properties.cpuLow());
        a.put("minReplicas", properties.minReplicas());
        a.put("maxReplicas", properties.maxReplicas());
        a.put("cooldownSeconds", properties.cooldown().toSeconds());
        a.put("checkIntervalSeconds", properties.checkInterval().toSeconds());
        a.put("schedulerEnabled", schedulerEnabled);

        Instant lastScale = scalingService.getLastScaleTime().orElse(null);
        long remaining = 0;
        if (lastScale != null) {
            long elapsed = Duration.between(lastScale, clock.instant()).toSeconds();
            remaining = Math.max(0, properties.cooldown().toSeconds() - elapsed);
        }
        a.put("lastScaleTime", lastScale);
        a.put("cooldownRemainingSeconds", remaining);
        a.put("lastDecision", scalingService.getLastDecision().orElse(null));
        return a;
    }

    private static Map<String, Object> assemble(Map<String, Object> result, Map<String, Object> prom,
            Map<String, Object> exporter, Map<String, Object> cpu, Map<String, Object> replicas) {
        result.put("prometheus", prom);
        result.put("exporter", exporter);
        result.put("cpu", cpu);
        result.put("replicas", replicas);
        return result;
    }
}
