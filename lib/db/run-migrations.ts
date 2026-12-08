import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

/**
 * Aplica las migraciones pendientes de forma segura e idempotente.
 *
 * - Usa una sola conexión y un advisory lock de sesión: si dos instancias
 *   arrancan a la vez (p. ej. un despliegue que solapa con la anterior), solo
 *   una migra y la otra espera y luego no encuentra nada pendiente.
 * - Drizzle registra lo aplicado en `drizzle.__drizzle_migrations`, por lo que
 *   repetirla es inocua.
 * - Con Neon, usa la URL DIRECTA (sin `-pooler`) si la pasarela del pooler
 *   rechaza los advisory locks de sesión.
 */

/** Clave arbitraria y estable del advisory lock ("nefroia" en ASCII, truncado). */
export const MIGRATION_LOCK_KEY = 6_377_068_821;

const LOCK_WAIT_MS = 120_000;
const LOCK_POLL_MS = 1000;

export type RunMigrationsOptions = {
  connectionString: string;
  migrationsFolder?: string;
  log?: (message: string) => void;
};

export async function runMigrations({
  connectionString,
  migrationsFolder = "./lib/db/migrations",
  log = console.log,
}: RunMigrationsOptions): Promise<void> {
  const connection = postgres(connectionString, {
    connect_timeout: 30,
    max: 1,
    // Avisos compactos (p. ej. "pgvector no está instalado" de la 0003).
    onnotice: (notice) => log(`NOTICE: ${notice.message}`),
  });

  try {
    const deadline = Date.now() + LOCK_WAIT_MS;
    let locked = false;
    while (!locked) {
      // biome-ignore lint/performance/noAwaitInLoops: espera activa del lock
      const [row] = await connection`
        SELECT pg_try_advisory_lock(${MIGRATION_LOCK_KEY}) AS locked`;
      locked = row.locked === true;
      if (!locked) {
        if (Date.now() > deadline) {
          throw new Error(
            "No se pudo obtener el lock de migraciones (otra instancia sigue migrando)."
          );
        }
        log("Esperando a que otra instancia termine las migraciones...");
        await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));
      }
    }

    try {
      const start = Date.now();
      log("Aplicando migraciones...");
      await migrate(drizzle(connection), { migrationsFolder });
      log(`Migraciones al día (${Date.now() - start} ms).`);
    } finally {
      await connection`SELECT pg_advisory_unlock(${MIGRATION_LOCK_KEY})`;
    }
  } finally {
    await connection.end({ timeout: 5 });
  }
}
