package com.autoscalelab.autoscaler;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import com.autoscalelab.autoscaler.client.SwarmClient;

/**
 * API du dashboard dans l'application complète (mode simulation, Prometheus
 * injoignable sur le port 1, boucle automatique désactivée).
 */
@SpringBootTest(properties = {
        "autoscaler.scheduler.enabled=false",
        "prometheus.url=http://localhost:1"
})
class DashboardApiTests {

    private static final String DASHBOARD = "http://localhost:5173";

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private SwarmClient swarmClient;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).build();
    }

    @Test
    void overviewSignalePrometheusIndisponibleSansErreurHttp() throws Exception {
        mvc.perform(get("/api/dashboard/overview"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.autoscaler.status").value("UP"))
                .andExpect(jsonPath("$.autoscaler.mode").value("SIMULATION"))
                .andExpect(jsonPath("$.autoscaler.cpuHigh").value(75.0))
                .andExpect(jsonPath("$.autoscaler.cpuLow").value(30.0))
                .andExpect(jsonPath("$.prometheus.status").value("DOWN"))
                .andExpect(jsonPath("$.exporter.status").value("UNKNOWN"))
                .andExpect(jsonPath("$.cpu.value").isEmpty())
                .andExpect(jsonPath("$.replicas.running").isEmpty());
    }

    @Test
    void historiqueAvecPrometheusIndisponibleRepond503() throws Exception {
        mvc.perform(get("/api/dashboard/history").param("range", "1h"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.error").exists());
    }

    @Test
    void periodeInconnueRefusee() throws Exception {
        mvc.perform(get("/api/dashboard/history").param("range", "5y"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void historiqueDesDecisionsVideAuDemarrage() throws Exception {
        mvc.perform(get("/api/scaling/history"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isArray())
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void leDashboardPeutLireLApi() throws Exception {
        mvc.perform(get("/api/scaling/history").header("Origin", DASHBOARD))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", DASHBOARD));
    }

    @Test
    void unAutreSiteNePeutPasLireLApi() throws Exception {
        mvc.perform(get("/api/status").header("Origin", "http://evil.example"))
                .andExpect(status().isForbidden());
    }

    @Test
    void leDashboardNePeutPasDeclencherDeScaling() throws Exception {
        // Pré-vérification CORS d'un POST depuis le dashboard : refusée
        mvc.perform(options("/api/scaling/check")
                        .header("Origin", DASHBOARD)
                        .header("Access-Control-Request-Method", "POST"))
                .andExpect(status().isForbidden());

        // POST direct depuis une autre origine : refusé
        mvc.perform(post("/api/scaling/check").header("Origin", DASHBOARD))
                .andExpect(status().isForbidden());

        assertThat(swarmClient.getReplicas("autoscalelab_app")).isEqualTo(1);
    }
}
