import crypto from "crypto";
import fs from "fs";
import path from "path";
import { getSupabaseServerClient } from "./supabaseAdmin";

export type GeniusPayEnvironment = "sandbox" | "production";

export interface AgencyGeniusPayConfig {
  companyId: string;
  provider: "GENIUSPAY";
  enabled: boolean;
  environment: GeniusPayEnvironment;
  baseUrl: string;
  apiKey: string;
  apiSecret: string;
  webhookSecret: string;
  updatedAt?: string;
  source?: "supabase" | "local_file" | "env" | "none";
}

export interface MaskedGeniusPayConfig {
  companyId: string;
  enabled: boolean;
  configured: boolean;
  environment: GeniusPayEnvironment;
  baseUrl: string;
  apiKeyMasked: string;
  hasApiKey: boolean;
  hasApiSecret: boolean;
  hasWebhookSecret: boolean;
  updatedAt?: string;
  source: "supabase" | "local_file" | "env" | "none";
}

export const DEFAULT_GENIUSPAY_BASE_URL = "https://geniuspay.ci/api/v1";
const LOCAL_CONFIG_DIR = path.join(process.cwd(), ".data");
const LOCAL_CONFIG_FILE = path.join(LOCAL_CONFIG_DIR, "geniuspay-configs.json");

/**
 * Normalise la Base URL GeniusPay et migre automatiquement l'ancienne URL
 * https://pay.genius.ci vers la nouvelle URL officielle https://geniuspay.ci.
 */
export function normalizeGeniusPayBaseUrl(rawUrl?: string | null): string {
  const cleaned = (rawUrl || "").trim().replace(/\/+$/, "");
  if (!cleaned) return DEFAULT_GENIUSPAY_BASE_URL;
  const migrated = cleaned.replace(/^https?:\/\/pay\.genius\.ci(?=\/|$)/i, "https://geniuspay.ci");
  if (/^https?:\/\/geniuspay\.ci$/i.test(migrated)) {
    return `${migrated}/api/v1`;
  }
  return migrated;
}

export function maskSecretValue(secret?: string | null): string {
  const s = (secret || "").trim();
  if (!s) return "";
  if (s.length <= 10) return `${s.slice(0, 3)}••••`;
  return `${s.slice(0, 11)}••••${s.slice(-4)}`;
}

export function toMaskedConfig(cfg: AgencyGeniusPayConfig): MaskedGeniusPayConfig {
  return {
    companyId: cfg.companyId,
    enabled: cfg.enabled,
    configured: Boolean(cfg.apiKey && cfg.apiSecret),
    environment: cfg.environment,
    baseUrl: normalizeGeniusPayBaseUrl(cfg.baseUrl),
    apiKeyMasked: maskSecretValue(cfg.apiKey),
    hasApiKey: Boolean(cfg.apiKey),
    hasApiSecret: Boolean(cfg.apiSecret),
    hasWebhookSecret: Boolean(cfg.webhookSecret),
    updatedAt: cfg.updatedAt,
    source: cfg.source || "none",
  };
}

function readLocalConfigsMap(): Record<string, AgencyGeniusPayConfig> {
  try {
    if (!fs.existsSync(LOCAL_CONFIG_FILE)) return {};
    const raw = fs.readFileSync(LOCAL_CONFIG_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalConfig(cfg: AgencyGeniusPayConfig): boolean {
  try {
    if (!fs.existsSync(LOCAL_CONFIG_DIR)) {
      fs.mkdirSync(LOCAL_CONFIG_DIR, { recursive: true });
    }
    const map = readLocalConfigsMap();
    map[cfg.companyId] = cfg;
    fs.writeFileSync(LOCAL_CONFIG_FILE, JSON.stringify(map, null, 2), "utf8");
    return true;
  } catch {
    // Sur environnement serverless en lecture seule (ex: Vercel), on ignore silencieusement
    return false;
  }
}

function getEnvFallbackConfig(companyId: string): AgencyGeniusPayConfig {
  const envApiKey = (process.env.GENIUSPAY_API_KEY || "").trim();
  const envApiSecret = (process.env.GENIUSPAY_API_SECRET || "").trim();
  const envWebhookSecret = (process.env.GENIUSPAY_WEBHOOK_SECRET || "").trim();
  const envMode = (process.env.GENIUSPAY_ENV || "sandbox").toLowerCase() === "production" ? "production" : "sandbox";
  const envBaseUrl = normalizeGeniusPayBaseUrl(process.env.GENIUSPAY_BASE_URL);

  return {
    companyId,
    provider: "GENIUSPAY",
    enabled: true,
    environment: envMode,
    baseUrl: envBaseUrl,
    apiKey: envApiKey,
    apiSecret: envApiSecret,
    webhookSecret: envWebhookSecret,
    source: envApiKey || envApiSecret ? "env" : "none",
  };
}

/**
 * Récupère la configuration GeniusPay d'une agence (Supabase -> Fichier local dev -> Variables .env).
 */
export async function getAgencyGeniusPayConfig(companyId: string): Promise<AgencyGeniusPayConfig> {
  const cleanCompanyId = (companyId || "11111111-1111-1111-1111-111111111111").trim();

  // 1. Priorité Supabase (multi-appareils & production Vercel)
  const supabase = getSupabaseServerClient();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from("agency_payment_configs")
        .select("*")
        .eq("company_id", cleanCompanyId)
        .maybeSingle();

      if (!error && data) {
        return {
          companyId: cleanCompanyId,
          provider: "GENIUSPAY",
          enabled: data.enabled !== false,
          environment: data.environment === "production" ? "production" : "sandbox",
          baseUrl: normalizeGeniusPayBaseUrl(data.base_url),
          apiKey: (data.api_key || "").trim(),
          apiSecret: (data.api_secret || "").trim(),
          webhookSecret: (data.webhook_secret || "").trim(),
          updatedAt: data.updated_at || undefined,
          source: "supabase",
        };
      }
    } catch (err) {
      console.warn("[GeniusPay] Lecture Supabase agency_payment_configs ignorée:", err);
    }
  }

  // 2. Fichier local serveur (pratique en dev local avant exécution de la migration SQL)
  const localMap = readLocalConfigsMap();
  if (localMap[cleanCompanyId]) {
    const localCfg = localMap[cleanCompanyId];
    return {
      ...localCfg,
      companyId: cleanCompanyId,
      baseUrl: normalizeGeniusPayBaseUrl(localCfg.baseUrl),
      source: "local_file",
    };
  }

  // 3. Repli sur les variables d'environnement serveur (.env.local / Vercel)
  return getEnvFallbackConfig(cleanCompanyId);
}

/**
 * Enregistre la configuration GeniusPay d'une agence.
 * Les champs secrets laissés vides conservent leur valeur existante.
 */
export async function saveAgencyGeniusPayConfig(
  companyId: string,
  input: {
    enabled?: boolean;
    environment?: GeniusPayEnvironment;
    baseUrl?: string;
    apiKey?: string;
    apiSecret?: string;
    webhookSecret?: string;
  }
): Promise<{ config: AgencyGeniusPayConfig; savedTo: "supabase" | "local_file"; warning?: string }> {
  const cleanCompanyId = (companyId || "11111111-1111-1111-1111-111111111111").trim();
  const existing = await getAgencyGeniusPayConfig(cleanCompanyId);

  const merged: AgencyGeniusPayConfig = {
    companyId: cleanCompanyId,
    provider: "GENIUSPAY",
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : existing.enabled,
    environment:
      input.environment === "production"
        ? "production"
        : input.environment === "sandbox"
        ? "sandbox"
        : existing.environment,
    baseUrl: normalizeGeniusPayBaseUrl(input.baseUrl?.trim() || existing.baseUrl),
    apiKey: input.apiKey !== undefined && input.apiKey.trim() !== "" ? input.apiKey.trim() : existing.apiKey,
    apiSecret:
      input.apiSecret !== undefined && input.apiSecret.trim() !== "" ? input.apiSecret.trim() : existing.apiSecret,
    webhookSecret:
      input.webhookSecret !== undefined && input.webhookSecret.trim() !== ""
        ? input.webhookSecret.trim()
        : existing.webhookSecret,
    updatedAt: new Date().toISOString(),
  };

  let savedToSupabase = false;
  let supabaseWarning: string | undefined;

  const supabase = getSupabaseServerClient();
  if (supabase) {
    try {
      const { error } = await supabase.from("agency_payment_configs").upsert(
        {
          company_id: merged.companyId,
          provider: "GENIUSPAY",
          enabled: merged.enabled,
          environment: merged.environment,
          base_url: merged.baseUrl,
          api_key: merged.apiKey,
          api_secret: merged.apiSecret,
          webhook_secret: merged.webhookSecret,
          updated_at: merged.updatedAt,
        },
        { onConflict: "company_id" }
      );
      if (!error) {
        savedToSupabase = true;
      } else {
        supabaseWarning = `Sauvegarde Supabase impossible (${error.message}). Exécutez la migration supabase/migrations/geniuspay_integration.sql et configurez SUPABASE_SERVICE_ROLE_KEY.`;
      }
    } catch (err: any) {
      supabaseWarning = `Erreur Supabase : ${err?.message || "inconnue"}`;
    }
  } else {
    supabaseWarning = "Supabase serveur non configuré ; sauvegarde effectuée en local (.data/geniuspay-configs.json).";
  }

  // Toujours synchroniser en local si possible (dev)
  writeLocalConfig({ ...merged, source: savedToSupabase ? "supabase" : "local_file" });

  return {
    config: { ...merged, source: savedToSupabase ? "supabase" : "local_file" },
    savedTo: savedToSupabase ? "supabase" : "local_file",
    warning: savedToSupabase ? undefined : supabaseWarning,
  };
}

/**
 * Vérification cryptographique officielle du Webhook GeniusPay :
 * HMAC-SHA256 sur `${timestamp}.${rawPayload}` comparé en temps constant avec `X-Webhook-Signature`.
 */
export function verifyGeniusPayWebhookSignature(
  rawPayload: string,
  timestamp: string,
  signature: string,
  webhookSecret: string
): boolean {
  if (!rawPayload || !timestamp || !signature || !webhookSecret) return false;
  try {
    const expected = crypto
      .createHmac("sha256", webhookSecret.trim())
      .update(`${timestamp.trim()}.${rawPayload}`)
      .digest("hex");

    const sigBuf = Buffer.from(signature.trim(), "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  } catch {
    return false;
  }
}

export function mapOperatorToGeniusPayMethod(method?: string): string | undefined {
  const m = (method || "").trim().toLowerCase();
  if (m === "wave") return "wave";
  if (m === "orange" || m === "orange_money") return "orange_money";
  if (m === "mtn" || m === "mtn_momo" || m === "mtn_money") return "mtn_money";
  if (m === "moov" || m === "moov_money") return "moov_money";
  if (m === "card" || m === "carte") return "card";
  return undefined;
}

export function mapOperatorToDbMethod(method?: string): string {
  const m = (method || "").trim().toLowerCase();
  if (m === "wave") return "WAVE";
  if (m === "orange" || m === "orange_money") return "ORANGE_MONEY";
  if (m === "mtn" || m === "mtn_momo" || m === "mtn_money") return "MTN_MOMO";
  if (m === "moov" || m === "moov_money") return "MOOV_MONEY";
  return "MOBILE_MONEY";
}

export function normalizeIvoryCoastPhone(rawPhone?: string): string {
  const digits = (rawPhone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("225")) return `+${digits}`;
  return `+225${digits}`;
}

/**
 * Appelle l'API GeniusPay pour initialiser une transaction et récupérer la checkout_url.
 */
export async function createGeniusPayCheckout(
  config: AgencyGeniusPayConfig,
  params: {
    amount: number;
    currency?: string;
    paymentMethod?: string;
    description: string;
    customer: {
      name: string;
      email?: string;
      phone?: string;
    };
    successUrl: string;
    errorUrl: string;
    metadata: Record<string, any>;
  }
): Promise<{
  ok: boolean;
  reference?: string;
  checkoutUrl?: string;
  raw?: any;
  errorMessage?: string;
  httpStatus?: number;
}> {
  const endpoint = `${normalizeGeniusPayBaseUrl(config.baseUrl)}/merchant/payments`;

  const bodyPayload: Record<string, any> = {
    amount: Math.round(params.amount),
    currency: params.currency || "XOF",
    description: params.description.slice(0, 480),
    customer: {
      name: params.customer.name,
      ...(params.customer.email ? { email: params.customer.email } : {}),
      ...(params.customer.phone ? { phone: normalizeIvoryCoastPhone(params.customer.phone) } : {}),
    },
    success_url: params.successUrl,
    error_url: params.errorUrl,
    return_url: params.successUrl,
    metadata: params.metadata,
  };

  if (params.paymentMethod) {
    bodyPayload.payment_method = params.paymentMethod;
  }

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-API-Key": config.apiKey,
        "X-API-Secret": config.apiSecret,
      },
      body: JSON.stringify(bodyPayload),
      cache: "no-store",
    });

    const text = await response.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { rawText: text };
    }

    if (!response.ok) {
      const apiMsg =
        parsed?.message ||
        parsed?.error ||
        parsed?.errors?.[0]?.message ||
        `Erreur API GeniusPay (HTTP ${response.status})`;
      return {
        ok: false,
        httpStatus: response.status,
        errorMessage: apiMsg,
        raw: parsed,
      };
    }

    const dataObj = parsed?.data || parsed || {};
    const reference =
      dataObj.reference ||
      dataObj.payment_reference ||
      dataObj.transaction_id ||
      dataObj.id ||
      "";
    const checkoutUrl =
      dataObj.checkout_url ||
      dataObj.payment_url ||
      dataObj.redirect_url ||
      dataObj.url ||
      "";

    if (!checkoutUrl) {
      return {
        ok: false,
        httpStatus: response.status,
        errorMessage: "GeniusPay n'a pas renvoyé d'URL de paiement (checkout_url).",
        raw: parsed,
      };
    }

    return {
      ok: true,
      httpStatus: response.status,
      reference: String(reference),
      checkoutUrl: String(checkoutUrl),
      raw: parsed,
    };
  } catch (err: any) {
    return {
      ok: false,
      errorMessage: `Connexion impossible vers GeniusPay (${err?.message || "erreur réseau"}).`,
    };
  }
}

/**
 * Interroge l'API GeniusPay pour vérifier le statut réel d'une transaction via sa référence.
 */
export async function fetchGeniusPayPaymentStatus(
  config: AgencyGeniusPayConfig,
  reference: string
): Promise<{
  ok: boolean;
  status: "PAYÉ" | "EN_ATTENTE" | "ÉCHOUÉ";
  rawStatus?: string;
  amount?: number;
  raw?: any;
}> {
  const endpoint = `${normalizeGeniusPayBaseUrl(config.baseUrl)}/merchant/payments/${encodeURIComponent(reference)}`;
  try {
    const response = await fetch(endpoint, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "X-API-Key": config.apiKey,
        "X-API-Secret": config.apiSecret,
      },
      cache: "no-store",
    });

    const parsed = await response.json().catch(() => null);
    if (!response.ok || !parsed) {
      return { ok: false, status: "EN_ATTENTE", raw: parsed };
    }

    const dataObj = parsed?.data || parsed;
    const rawSt = String(dataObj?.status || "").toLowerCase();

    if (["success", "succeeded", "completed", "paid", "approved", "paye", "payé", "valide", "validé"].includes(rawSt)) {
      return {
        ok: true,
        status: "PAYÉ",
        rawStatus: rawSt,
        amount: Number(dataObj?.amount) || undefined,
        raw: parsed,
      };
    }

    if (["failed", "cancelled", "canceled", "expired", "rejected", "error", "echoue", "échoué"].includes(rawSt)) {
      return {
        ok: true,
        status: "ÉCHOUÉ",
        rawStatus: rawSt,
        amount: Number(dataObj?.amount) || undefined,
        raw: parsed,
      };
    }

    return {
      ok: true,
      status: "EN_ATTENTE",
      rawStatus: rawSt,
      amount: Number(dataObj?.amount) || undefined,
      raw: parsed,
    };
  } catch {
    return { ok: false, status: "EN_ATTENTE" };
  }
}
