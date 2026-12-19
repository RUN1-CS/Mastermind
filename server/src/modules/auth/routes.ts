import { Hono } from "hono";
import { z } from "zod";
import { LocaleSchema, type Me } from "@mastermind/contracts";
import { listProviders } from "../../db/oidc.ts";
import { setUserLocale } from "../../db/users.ts";
import { AppError } from "../../errors.ts";
import type { AppEnv, Services } from "../../services.ts";
import { requireAuth } from "./guards.ts";
import { beginLogin, completeLogin, SignInError } from "./oidc.ts";
import { endSession, rateLimit, startSession } from "./session.ts";

export function authRoutes(services: Services) {
  const app = new Hono<AppEnv>();
  const limit = rateLimit(30, 60_000);

  app.get("/auth/providers", async (c) => {
    const providers = await listProviders(services.pool, true);
    return c.json({
      providers: providers.map((p) => ({ id: p.id, name: p.name })),
    });
  });

  app.get("/auth/oidc/:id/login", limit, async (c) => {
    try {
      const url = await beginLogin(
        services,
        c.req.param("id"),
        c.req.query("returnTo"),
      );
      return c.redirect(url.toString(), 302);
    } catch (error) {
      if (error instanceof SignInError)
        return c.redirect(`/login?error=${error.reason}`, 302);
      throw error;
    }
  });

  app.get("/auth/oidc/:id/callback", limit, async (c) => {
    const providerId = c.req.param("id");
    try {
      const search = new URL(c.req.url).search;
      const result = await completeLogin(
        services,
        providerId,
        `${c.req.path}${search}`,
      );
      await startSession(services, c, result.user.id, result.groups);
      c.set("auth", {
        user: {
          id: result.user.id,
          email: result.user.email,
          displayName: result.user.display_name,
          locale: result.user.locale,
        },
        sessionId: "",
        groups: result.groups,
        grants: [],
      });
      await services.audit(c, {
        action: result.created ? "auth.sign_in.first" : "auth.sign_in",
        targetType: "user",
        targetId: result.user.id,
        after: { provider: providerId },
      });
      return c.redirect(result.returnTo, 302);
    } catch (error) {
      if (error instanceof SignInError) {
        services.logger.info(
          { provider: providerId, reason: error.reason },
          "sign-in refused",
        );
        return c.redirect(`/login?error=${error.reason}`, 302);
      }
      throw error;
    }
  });

  app.post("/auth/logout", async (c) => {
    const auth = c.get("auth");
    await endSession(services, c);
    if (auth)
      await services.audit(c, {
        action: "auth.sign_out",
        targetType: "user",
        targetId: auth.user.id,
      });
    return c.json({ ok: true });
  });

  app.get("/me", (c) => {
    const auth = requireAuth(c);
    const body: Me = { user: auth.user, grants: auth.grants };
    return c.json(body);
  });

  app.patch("/me/preferences", async (c) => {
    const auth = requireAuth(c);
    const body = z
      .object({ locale: LocaleSchema })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success)
      throw new AppError(
        "validation_failed",
        "locale must be en or ja",
        body.error.issues,
      );
    await setUserLocale(services.pool, auth.user.id, body.data.locale);
    return c.json({ ok: true });
  });

  return app;
}
