/**
 * Hook de arranque de Next.js. Valida la configuración mínima, aplica las
 * migraciones si RUN_MIGRATIONS_ON_START=true y, de forma
 * opcional, activa OpenTelemetry genérico (OTLP) si se define
 * `OTEL_EXPORTER_OTLP_ENDPOINT`.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  const { validateEnv } = await import("./lib/env");
  validateEnv();

  // Hosting sin paso previo al despliegue (p. ej. Render gratis): migra al
  // arrancar. Idempotente y con advisory lock (ver lib/db/run-migrations.ts).
  if (
    process.env.RUN_MIGRATIONS_ON_START === "true" &&
    process.env.POSTGRES_URL &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const { runMigrations } = await import("./lib/db/run-migrations");
    await runMigrations({
      connectionString: process.env.POSTGRES_URL,
      log: (message) => console.log(`[nefroia] ${message}`),
    });
  }

  if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
    const { registerTelemetry } = await import("ai");
    const { OpenTelemetry } = await import("@ai-sdk/otel");
    const { registerOtel } = await import("./lib/otel");
    registerOtel(process.env.OTEL_SERVICE_NAME ?? "nefroia");
    registerTelemetry(new OpenTelemetry());
  }
}
