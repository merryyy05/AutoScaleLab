package com.autoscalelab.autoscaler.dashboard;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

import com.autoscalelab.autoscaler.dashboard.PrometheusReader.Point;
import com.autoscalelab.autoscaler.service.MetricsUnavailableException;

/** Lecture des réponses Prometheus du dashboard, sans Prometheus réel. */
class PrometheusReaderTest {

    @Test
    void litUnVecteurAvecSesEtiquettes() {
        String json = """
                {"status":"success","data":{"resultType":"vector","result":[
                  {"metric":{"service":"autoscalelab_app","container":"autoscalelab_app.1.a"},"value":[1762423200,"82.4"]},
                  {"metric":{"service":"autoscalelab_app","container":"autoscalelab_app.2.b"},"value":[1762423200,"NaN"]}
                ]}}""";

        var samples = PrometheusReader.parseVector(json);

        assertThat(samples).hasSize(1); // NaN ignoré
        assertThat(samples.get(0).value()).isEqualTo(82.4);
        assertThat(samples.get(0).labels())
                .containsEntry("container", "autoscalelab_app.1.a")
                .containsEntry("service", "autoscalelab_app");
    }

    @Test
    void litUneSerieTemporelle() {
        String json = """
                {"status":"success","data":{"resultType":"matrix","result":[
                  {"metric":{},"values":[[1762423200,"10"],[1762423215,"+Inf"],[1762423230,"95.5"]]}
                ]}}""";

        assertThat(PrometheusReader.parseMatrix(json))
                .containsExactly(new Point(1762423200, 10), new Point(1762423230, 95.5));
    }

    @Test
    void uneSerieAbsenteDonneUneListeVide() {
        String json = "{\"status\":\"success\",\"data\":{\"resultType\":\"matrix\",\"result\":[]}}";

        assertThat(PrometheusReader.parseMatrix(json)).isEmpty();
        assertThat(PrometheusReader.parseVector(json)).isEmpty();
    }

    @Test
    void uneErreurPrometheusEstSignalee() {
        String json = "{\"status\":\"error\",\"error\":\"parse error\"}";

        assertThatThrownBy(() -> PrometheusReader.parseVector(json))
                .isInstanceOf(MetricsUnavailableException.class)
                .hasMessageContaining("parse error");
        assertThatThrownBy(() -> PrometheusReader.parseMatrix("pas du json"))
                .isInstanceOf(MetricsUnavailableException.class);
        assertThatThrownBy(() -> PrometheusReader.parseVector(""))
                .isInstanceOf(MetricsUnavailableException.class);
    }

    @Test
    void prometheusInjoignableDonneUneErreurClaire() {
        PrometheusReader reader = new PrometheusReader("http://localhost:1",
                java.time.Duration.ofSeconds(1), java.time.Duration.ofSeconds(1));

        assertThatThrownBy(() -> reader.query("up"))
                .isInstanceOf(MetricsUnavailableException.class)
                .hasMessageContaining("Prometheus injoignable");
    }
}
