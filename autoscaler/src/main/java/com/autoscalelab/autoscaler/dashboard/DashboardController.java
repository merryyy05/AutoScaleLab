package com.autoscalelab.autoscaler.dashboard;

import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.autoscalelab.autoscaler.service.MetricsUnavailableException;

/**
 * API du dashboard web : uniquement des GET en lecture seule.
 * Aucune route ne modifie les réplicas, n'appelle Docker ou n'accepte de PromQL.
 */
@RestController
@RequestMapping("/api/dashboard")
public class DashboardController {

    private final DashboardService dashboardService;

    public DashboardController(DashboardService dashboardService) {
        this.dashboardService = dashboardService;
    }

    /** État des composants, CPU actuel, réplicas, configuration, dernière décision. */
    @GetMapping("/overview")
    public Map<String, Object> overview() {
        return dashboardService.overview();
    }

    /** Historique CPU et réplicas. range : 15m, 1h, 6h ou 24h. */
    @GetMapping("/history")
    public Map<String, Object> history(@RequestParam(defaultValue = "15m") String range) {
        return dashboardService.history(DashboardService.Range.parse(range));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, String>> badRequest(IllegalArgumentException e) {
        return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
    }

    @ExceptionHandler(MetricsUnavailableException.class)
    public ResponseEntity<Map<String, String>> unavailable(MetricsUnavailableException e) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(Map.of("error", e.getMessage()));
    }
}
