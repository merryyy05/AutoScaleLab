package com.autoscalelab.autoscaler.dashboard;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.util.UriBuilder;

import com.autoscalelab.autoscaler.service.MetricsUnavailableException;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Lecture de Prometheus pour le dashboard (lecture seule).
 *
 * Les requêtes PromQL sont construites côté serveur par {@link DashboardService} :
 * le navigateur ne peut jamais envoyer sa propre requête à Prometheus.
 */
@Component
public class PrometheusReader {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    /** Une série d'un résultat "vector" : étiquettes + valeur. */
    public record Sample(Map<String, String> labels, double value) {
    }

    /** Un point d'une série temporelle. */
    public record Point(long time, double value) {
    }

    private final RestClient restClient;
    private final String prometheusUrl;

    public PrometheusReader(
            @Value("${prometheus.url:http://localhost:9090}") String prometheusUrl,
            @Value("${prometheus.connect-timeout:2s}") Duration connectTimeout,
            @Value("${prometheus.read-timeout:5s}") Duration readTimeout) {

        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(connectTimeout);
        requestFactory.setReadTimeout(readTimeout);
        this.restClient = RestClient.builder()
                .baseUrl(prometheusUrl)
                .requestFactory(requestFactory)
                .build();
        this.prometheusUrl = prometheusUrl;
    }

    /** Requête instantanée. */
    public List<Sample> query(String promQl) {
        return parseVector(get(uri -> uri.path("/api/v1/query")
                .queryParam("query", "{q}")
                .build(promQl)));
    }

    /** Requête sur une période ; renvoie la première série (vide si aucune). */
    public List<Point> queryRange(String promQl, Instant start, Instant end, Duration step) {
        return parseMatrix(get(uri -> uri.path("/api/v1/query_range")
                .queryParam("query", "{q}")
                .queryParam("start", start.getEpochSecond())
                .queryParam("end", end.getEpochSecond())
                .queryParam("step", step.toSeconds())
                .build(promQl)));
    }

    private String get(Function<UriBuilder, URI> uri) {
        try {
            return restClient.get().uri(uri).retrieve().body(String.class);
        } catch (RestClientException e) {
            throw new MetricsUnavailableException(
                    "Prometheus injoignable ou en erreur (" + prometheusUrl + ")", e);
        }
    }

    static List<Sample> parseVector(String json) {
        List<Sample> samples = new ArrayList<>();
        for (JsonNode series : results(json)) {
            JsonNode value = series.path("value");
            Double v = number(value.path(1));
            if (v != null) {
                samples.add(new Sample(labels(series.path("metric")), v));
            }
        }
        return samples;
    }

    static List<Point> parseMatrix(String json) {
        List<Point> points = new ArrayList<>();
        JsonNode results = results(json);
        if (results.isEmpty()) {
            return points;
        }
        for (JsonNode pair : results.get(0).path("values")) {
            Double v = number(pair.path(1));
            if (v != null) {
                points.add(new Point(pair.path(0).asLong(), v));
            }
        }
        return points;
    }

    private static JsonNode results(String json) {
        if (json == null || json.isBlank()) {
            throw new MetricsUnavailableException("Réponse Prometheus vide");
        }
        JsonNode root;
        try {
            root = MAPPER.readTree(json);
        } catch (JacksonException e) {
            throw new MetricsUnavailableException("Réponse JSON Prometheus invalide", e);
        }
        if (!"success".equals(root.path("status").asText())) {
            throw new MetricsUnavailableException(
                    "Prometheus a répondu une erreur : " + root.path("error").asText("inconnue"));
        }
        JsonNode results = root.path("data").path("result");
        if (!results.isArray()) {
            throw new MetricsUnavailableException("Format de réponse Prometheus inattendu");
        }
        return results;
    }

    private static Map<String, String> labels(JsonNode metric) {
        Map<String, String> labels = new LinkedHashMap<>();
        metric.properties().forEach(e -> labels.put(e.getKey(), e.getValue().asText()));
        return labels;
    }

    /** Valeur numérique finie, sinon null ("NaN", "+Inf", texte...). */
    private static Double number(JsonNode node) {
        try {
            double v = Double.parseDouble(node.asText());
            return Double.isFinite(v) ? v : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
