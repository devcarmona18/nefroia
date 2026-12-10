/**
 * URL pública absoluta para redirecciones.
 *
 * Detrás del proxy de Render (y de casi cualquier PaaS), `request.url` trae la
 * dirección interna del contenedor (p. ej. http://0.0.0.0:10000), así que
 * `new URL(ruta, request.url)` manda al navegador a una dirección inalcanzable.
 * Orden de preferencia para el origen público:
 *   1. AUTH_URL o NEXT_PUBLIC_APP_URL (configurados en el despliegue);
 *   2. cabeceras X-Forwarded-Host / X-Forwarded-Proto del proxy;
 *   3. el propio request.url (desarrollo local).
 */
function originFromEnv(): string | null {
  for (const value of [process.env.AUTH_URL, process.env.NEXT_PUBLIC_APP_URL]) {
    if (!value) {
      continue;
    }
    try {
      return new URL(value).origin;
    } catch {
      // valor mal formado: se prueba el siguiente
    }
  }
  return null;
}

function originFromForwardedHeaders(request: Request): string | null {
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (!host) {
    return null;
  }
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  try {
    return new URL(`${proto}://${host}`).origin;
  } catch {
    return null;
  }
}

export function publicOrigin(request: Request): string {
  return (
    originFromEnv() ??
    originFromForwardedHeaders(request) ??
    new URL(request.url).origin
  );
}

/** `path` debe empezar por "/" (incluye NEXT_PUBLIC_BASE_PATH si aplica). */
export function publicUrl(path: string, request: Request): URL {
  return new URL(path, publicOrigin(request));
}
