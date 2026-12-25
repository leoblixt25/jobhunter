import "server-only";

import { getServerEnv } from "@/env";

/**
 * Scopes required by Firebase Admin Auth and Storage on Cloudflare Workers.
 * `cloud-platform` covers Identity Toolkit, Cloud Storage, and Firestore.
 */
export const FIREBASE_ADMIN_SCOPES = [
  "https://www.googleapis.com/auth/cloud-platform",
  "https://www.googleapis.com/auth/firebase.database",
  "https://www.googleapis.com/auth/firebase.messaging",
  "https://www.googleapis.com/auth/identitytoolkit",
  "https://www.googleapis.com/auth/userinfo.email",
];

export const FIRESTORE_SCOPE = "https://www.googleapis.com/auth/datastore";

export type ServiceAccountAccessToken = {
  access_token: string;
  expires_in: number;
};

const TOKEN_AUDIENCE = "https://oauth2.googleapis.com/token";
const tokenCache = new Map<string, { value: string; expiresAt: number }>();

function log(
  level: "info" | "error",
  step: string,
  details: Record<string, unknown> = {},
) {
  // Never log tokens, assertions, or private keys.
  const payload = { scope: "firebase/service-account-token", step, ...details };
  if (level === "error") console.error("[firebase/service-account-token]", payload);
  else console.info("[firebase/service-account-token]", payload);
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToDer(pem: string): Uint8Array {
  const body = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN [A-Z ]+-----/g, "")
    .replace(/-----END [A-Z ]+-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Exchanges a service-account-signed JWT for a Google OAuth2 access token.
 * Uses WebCrypto + global fetch so it works in Cloudflare `workerd`, where
 * `google-auth-library` / `gaxios` cannot refresh credentials.
 */
async function createAccessToken(
  clientEmail: string,
  privateKey: string,
  scope: string,
): Promise<ServiceAccountAccessToken> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(
    new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })),
  );
  const claim = base64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: clientEmail,
        sub: clientEmail,
        aud: TOKEN_AUDIENCE,
        scope,
        iat: now,
        exp: now + 3600,
      }),
    ),
  );
  const signingInput = `${header}.${claim}`;

  log("info", "jwt_sign_start", {
    scopeCount: scope.split(" ").filter(Boolean).length,
    hasClientEmail: Boolean(clientEmail),
    privateKeyLength: privateKey.length,
    privateKeyHasBegin: privateKey.includes("BEGIN"),
    privateKeyHasEnd: privateKey.includes("END"),
    privateKeyHasNewlines: privateKey.includes("\n"),
  });

  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey(
      "pkcs8",
      pemToDer(privateKey) as BufferSource,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["sign"],
    );
  } catch (error) {
    log("error", "jwt_sign_import_key_failed", {
      errorName: error instanceof Error ? error.name : "Error",
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }

  let signature: ArrayBuffer;
  try {
    signature = await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      key,
      new TextEncoder().encode(signingInput),
    );
  } catch (error) {
    log("error", "jwt_sign_failed", {
      errorName: error instanceof Error ? error.name : "Error",
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
  const assertion = `${signingInput}.${base64Url(new Uint8Array(signature))}`;
  log("info", "jwt_sign_ok", { assertionLength: assertion.length });

  log("info", "oauth_token_exchange_start", { aud: TOKEN_AUDIENCE });
  const response = await fetch(TOKEN_AUDIENCE, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok) {
    const bodyText = await response.text().catch(() => "");
    let oauthError: unknown = undefined;
    let oauthErrorDescription: unknown = undefined;
    try {
      const parsed = JSON.parse(bodyText) as Record<string, unknown>;
      oauthError = parsed.error;
      oauthErrorDescription = parsed.error_description;
    } catch {
      // ignore parse error; do not log raw body if not JSON
    }
    log("error", "oauth_token_exchange_failed", {
      status: response.status,
      oauthError: typeof oauthError === "string" ? oauthError : undefined,
      oauthErrorDescription:
        typeof oauthErrorDescription === "string" ? oauthErrorDescription : undefined,
    });
    throw new Error(`Firebase OAuth token request failed (${response.status})`);
  }

  const token = (await response.json()) as ServiceAccountAccessToken & {
    token_type?: string;
  };
  log("info", "oauth_token_exchange_ok", {
    status: response.status,
    tokenType: typeof token.token_type === "string" ? token.token_type : undefined,
    expiresIn: token.expires_in,
    accessTokenLength:
      typeof token.access_token === "string" ? token.access_token.length : 0,
  });
  return token;
}

/**
 * Returns a cached Google OAuth2 access token for the requested scope.
 * Never logs the token, assertion, or private key.
 */
export async function getServiceAccountAccessToken(
  scope: string = FIREBASE_ADMIN_SCOPES.join(" "),
): Promise<ServiceAccountAccessToken> {
  const env = getServerEnv();
  const clientEmail = env.FIREBASE_CLIENT_EMAIL;
  const privateKey = env.FIREBASE_PRIVATE_KEY;
  if (!clientEmail || !privateKey) {
    log("error", "missing_service_account_credentials", {
      hasClientEmail: Boolean(clientEmail),
      hasPrivateKey: Boolean(privateKey),
    });
    throw new Error(
      "Firebase Admin credentials are missing (FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY).",
    );
  }

  const cached = tokenCache.get(scope);
  if (cached && cached.expiresAt > Date.now()) {
    log("info", "token_cache_hit", {
      scopeCount: scope.split(" ").filter(Boolean).length,
      expiresInSeconds: Math.max(1, Math.floor((cached.expiresAt - Date.now()) / 1000)),
    });
    return {
      access_token: cached.value,
      expires_in: Math.max(1, Math.floor((cached.expiresAt - Date.now()) / 1000)),
    };
  }

  log("info", "token_cache_miss", {
    scopeCount: scope.split(" ").filter(Boolean).length,
  });
  const token = await createAccessToken(clientEmail, privateKey, scope);
  tokenCache.set(scope, {
    value: token.access_token,
    expiresAt: Date.now() + Math.max(1, token.expires_in - 300) * 1000,
  });
  return token;
}
