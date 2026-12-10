import { afterEach, describe, expect, it, vi } from "vitest";
import { publicOrigin, publicUrl } from "@/lib/public-url";

const interna = "http://0.0.0.0:10000/sso?token=x";

describe("publicUrl: redirecciones detrás del proxy de Render", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("usa AUTH_URL en vez de la dirección interna del contenedor", () => {
    vi.stubEnv("AUTH_URL", "https://nefroia.onrender.com");
    expect(publicUrl("/sso/check", new Request(interna)).href).toBe(
      "https://nefroia.onrender.com/sso/check"
    );
  });

  it("sin variables, usa X-Forwarded-Host/Proto", () => {
    vi.stubEnv("AUTH_URL", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    const req = new Request(interna, {
      headers: {
        "x-forwarded-host": "app.ejemplo.com",
        "x-forwarded-proto": "https",
      },
    });
    expect(publicOrigin(req)).toBe("https://app.ejemplo.com");
  });

  it("en local, sin proxy ni variables, conserva request.url", () => {
    vi.stubEnv("AUTH_URL", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    expect(publicOrigin(new Request("http://localhost:3000/x"))).toBe(
      "http://localhost:3000"
    );
  });
});
