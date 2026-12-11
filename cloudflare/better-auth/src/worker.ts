import { betterAuth } from "better-auth";

interface Env {
  DB: D1Database;
  BETTER_AUTH_SECRET: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  RESEND_API_KEY?: string;
  AUTH_FROM_EMAIL?: string;
}

const BASE_URL = "https://www.printhubbs.in";
const TRUSTED_ORIGINS = [
  "https://www.printhubbs.in",
  "https://printhubbs.in",
  "https://printshubbs.vercel.app",
];

/**
 * Separate, opt-in Better Auth service for the migration.
 * This worker is NOT currently routed from the public storefront.
 * Never forward an arbitrary caller-controlled base URL or Origin.
 */
async function sendAuthEmail(env: Env, to: string, subject: string, url: string): Promise<void> {
  if (!env.RESEND_API_KEY || !env.AUTH_FROM_EMAIL) {
    throw new Error("Verification email provider is not configured");
  }
  const result = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.AUTH_FROM_EMAIL,
      to: [to],
      subject,
      text: `Printshubbs security link: ${url}\nIf you didn't request this, ignore the message.`,
    }),
  });
  if (!result.ok) throw new Error("Authentication email delivery failed");
}

export function makeAuth(env: Env, context?: ExecutionContext) {
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be configured with at least 32 characters");
  }

  const google =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID,
            clientSecret: env.GOOGLE_CLIENT_SECRET,
          },
        }
      : undefined;

  return betterAuth({
    appName: "Printshubbs",
    baseURL: BASE_URL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    trustedOrigins: TRUSTED_ORIGINS,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      requireEmailVerification: true,
      sendResetPassword: async ({ user, url }) => {
        const task = sendAuthEmail(env, user.email, "Reset your Printshubbs password", url);
        if (context) context.waitUntil(task.catch(error => console.error("Reset email failed:", error)));
        else await task;
      },
    },
    ...(google ? { socialProviders: google } : {}),
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      sendVerificationEmail: async ({ user, url }) => {
        const task = sendAuthEmail(env, user.email, "Verify your Printshubbs email", url);
        if (context) context.waitUntil(task.catch(error => console.error("Verification email failed:", error)));
        else await task;
      },
    },
    user: {
      modelName: "ba_user",
    },
    session: {
      modelName: "ba_session",
      expiresIn: 60 * 60 * 12,
      updateAge: 60 * 60,
    },
    account: {
      modelName: "ba_account",
    },
    verification: {
      modelName: "ba_verification",
    },
    advanced: {
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip"],
      },
    },
  });
}

export default {
  async fetch(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json({ ok: true, service: "printshubbs-better-auth", stage: "pre-production" });
    }
    if (!url.pathname.startsWith("/api/auth/")) {
      return new Response("Not Found", { status: 404 });
    }
    if (request.method !== "GET" && request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    // Better Auth checks trusted origins on sensitive operations. Avoid
    // exposing a permissive cross-origin proxy around its cookie endpoints.
    const origin = request.headers.get("Origin");
    if (origin && !TRUSTED_ORIGINS.includes(origin)) {
      return Response.json({ error: "Origin not allowed" }, { status: 403 });
    }

    const emailAction = ["/sign-up/email", "/request-password-reset", "/send-verification-email"].some(
      action => url.pathname === "/api/auth" + action
    );
    if (emailAction && (!env.RESEND_API_KEY || !env.AUTH_FROM_EMAIL)) {
      return Response.json(
        { error: "Authentication email provider is not configured" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    const result = await makeAuth(env, context).handler(request);
    const headers = new Headers(result.headers);
    headers.set("Cache-Control", "no-store");
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Vary", "Origin");
    // Keep all Set-Cookie headers from Better Auth unchanged.
    return new Response(result.body, {
      status: result.status,
      statusText: result.statusText,
      headers,
    });
  },
};
