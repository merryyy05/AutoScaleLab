package com.autoscalelab.autoscaler.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Autorise le dashboard (http://localhost:5173 par défaut) à LIRE l'API
 * depuis un autre port. Seules les requêtes GET sont autorisées : un site
 * tiers ne peut pas lire l'API, et le dashboard ne peut rien modifier.
 *
 * En développement, le serveur Vite relaie /api vers le port 8085 (même
 * origine) : cette configuration sert surtout à un dashboard servi ailleurs.
 */
@Configuration
public class DashboardCorsConfig implements WebMvcConfigurer {

    private final String[] allowedOrigins;

    public DashboardCorsConfig(
            @Value("${dashboard.allowed-origins:http://localhost:5173,http://127.0.0.1:5173}")
            String[] allowedOrigins) {
        this.allowedOrigins = allowedOrigins;
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
                .allowedOrigins(allowedOrigins)
                .allowedMethods("GET")
                .allowCredentials(false)
                .maxAge(3600);
    }
}
