"use client";

export type ConnectionUserCategory = "LOCATAIRE" | "PROPRIETAIRE" | "GERANT";
export type ConnectionActionType = "CONNEXION" | "DECONNEXION";
export type ConnectionStatusType = "SUCCÈS" | "REFUSÉ";

export interface ConnectionHistoryEntry {
  id: string;
  companyId: string;
  userId: string;
  userName: string;
  userLogin: string;
  userPhone?: string;
  userType: ConnectionUserCategory;
  roleLabel: string;
  portal: "/locataire" | "/proprietaire" | "/app";
  contextInfo?: string; // e.g. logement/bien pour un locataire
  action: ConnectionActionType;
  status: ConnectionStatusType;
  reason?: string;
  timestamp: string; // ISO string
  deviceType: "Ordinateur" | "Mobile" | "Tablette";
  deviceLabel: string; // e.g. "Chrome • Windows"
}

export const CONNECTION_HISTORY_STORAGE_KEY = "gestimmo_connection_history";
const MAX_HISTORY_ENTRIES = 500;

/**
 * Détecte de façon légère l'appareil et le navigateur à partir du User-Agent.
 */
export function detectClientDevice(): {
  deviceType: "Ordinateur" | "Mobile" | "Tablette";
  deviceLabel: string;
} {
  if (typeof navigator === "undefined") {
    return { deviceType: "Ordinateur", deviceLabel: "Navigateur Web" };
  }

  const ua = navigator.userAgent || "";
  const uaLower = ua.toLowerCase();

  let deviceType: "Ordinateur" | "Mobile" | "Tablette" = "Ordinateur";
  if (/ipad|tablet|playbook|silk|(android(?!.*mobi))/i.test(ua)) {
    deviceType = "Tablette";
  } else if (/mobile|iphone|ipod|android|blackberry|iemobile|opera mini/i.test(uaLower)) {
    deviceType = "Mobile";
  }

  let browser = "Navigateur";
  if (uaLower.includes("edg/") || uaLower.includes("edge/")) browser = "Edge";
  else if (uaLower.includes("opr/") || uaLower.includes("opera")) browser = "Opera";
  else if (uaLower.includes("firefox")) browser = "Firefox";
  else if (uaLower.includes("chrome") || uaLower.includes("crios")) browser = "Chrome";
  else if (uaLower.includes("safari")) browser = "Safari";

  let os = "Système";
  if (uaLower.includes("windows")) os = "Windows";
  else if (uaLower.includes("iphone") || uaLower.includes("ipad") || uaLower.includes("ipod")) os = "iOS";
  else if (uaLower.includes("android")) os = "Android";
  else if (uaLower.includes("mac os") || uaLower.includes("macintosh")) os = "macOS";
  else if (uaLower.includes("linux")) os = "Linux";

  return {
    deviceType,
    deviceLabel: `${browser} • ${os}`,
  };
}

/**
 * Détermine la catégorie normalisée (LOCATAIRE, PROPRIETAIRE, GERANT) à partir du rôle / portail.
 */
export function resolveConnectionCategory(
  portal: string,
  role?: string
): { userType: ConnectionUserCategory; roleLabel: string; portalPath: "/locataire" | "/proprietaire" | "/app" } {
  const rNorm = (role || "").trim().toLowerCase();
  const pNorm = (portal || "").trim().toUpperCase();

  if (pNorm === "LOCATAIRE" || rNorm.includes("locataire")) {
    return { userType: "LOCATAIRE", roleLabel: "Locataire", portalPath: "/locataire" };
  }
  if (pNorm === "PROPRIETAIRE" || rNorm.includes("propriétaire") || rNorm.includes("proprietaire")) {
    return { userType: "PROPRIETAIRE", roleLabel: "Propriétaire", portalPath: "/proprietaire" };
  }

  let roleLabel = "Gérant";
  if (rNorm.includes("super")) roleLabel = "Administrateur";
  else if (rNorm.includes("admin")) roleLabel = "Administrateur";
  else if (rNorm.includes("comptable")) roleLabel = "Comptable";
  else if (rNorm.includes("agent") || rNorm.includes("terrain")) roleLabel = "Agent de terrain";
  else if (rNorm.includes("gestionnaire")) roleLabel = "Gestionnaire";
  else if (rNorm.includes("gérant") || rNorm.includes("gerant")) roleLabel = "Gérant";
  else if (role && role.trim()) roleLabel = role.trim();

  return { userType: "GERANT", roleLabel, portalPath: "/app" };
}

/**
 * Lit l'historique complet des connexions depuis localStorage.
 */
export function getConnectionHistory(): ConnectionHistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(CONNECTION_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && item.id && item.timestamp);
  } catch (e) {
    console.error("Erreur lecture historique des connexions:", e);
    return [];
  }
}

/**
 * Enregistre un nouvel événement de connexion ou déconnexion.
 */
export function recordConnectionEvent(input: {
  companyId?: string;
  userId?: string;
  userName: string;
  userLogin?: string;
  userPhone?: string;
  userType: ConnectionUserCategory;
  roleLabel: string;
  portal: "/locataire" | "/proprietaire" | "/app";
  contextInfo?: string;
  action: ConnectionActionType;
  status?: ConnectionStatusType;
  reason?: string;
}): ConnectionHistoryEntry | null {
  if (typeof window === "undefined") return null;

  try {
    const activeCompanyId =
      input.companyId ||
      localStorage.getItem("gestimmo_active_company_id") ||
      "11111111-1111-1111-1111-111111111111";

    const device = detectClientDevice();
    const entry: ConnectionHistoryEntry = {
      id: `CONN-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`,
      companyId: activeCompanyId,
      userId: String(input.userId || input.userLogin || input.userName),
      userName: input.userName.trim() || "Utilisateur",
      userLogin: (input.userLogin || "").trim(),
      userPhone: (input.userPhone || "").trim() || undefined,
      userType: input.userType,
      roleLabel: input.roleLabel,
      portal: input.portal,
      contextInfo: input.contextInfo?.trim() || undefined,
      action: input.action,
      status: input.status || "SUCCÈS",
      reason: input.reason,
      timestamp: new Date().toISOString(),
      deviceType: device.deviceType,
      deviceLabel: device.deviceLabel,
    };

    const existing = getConnectionHistory();
    // Éviter les doublons immédiats (< 3 secondes) pour le même utilisateur et la même action
    const recentDuplicate = existing[0];
    if (
      recentDuplicate &&
      recentDuplicate.userId === entry.userId &&
      recentDuplicate.action === entry.action &&
      recentDuplicate.userType === entry.userType &&
      Math.abs(new Date(entry.timestamp).getTime() - new Date(recentDuplicate.timestamp).getTime()) < 3000
    ) {
      return recentDuplicate;
    }

    const updated = [entry, ...existing].slice(0, MAX_HISTORY_ENTRIES);
    localStorage.setItem(CONNECTION_HISTORY_STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new Event("gestimmo_connection_history_updated"));
    window.dispatchEvent(new Event("storage"));
    return entry;
  } catch (e) {
    console.error("Erreur enregistrement historique de connexion:", e);
    return null;
  }
}

/**
 * Initialise une entrée réelle pour les sessions déjà ouvertes dans le navigateur
 * si l'historique est vide au moment de l'activation du module.
 */
export function ensureCurrentActiveSessionsLogged(): ConnectionHistoryEntry[] {
  if (typeof window === "undefined") return [];
  const existing = getConnectionHistory();
  if (existing.length > 0) return existing;

  const sessionChecks: Array<{ storageKey: string; portal: string }> = [
    { storageKey: "gestimmo_admin_user", portal: "ADMIN" },
    { storageKey: "gestimmo_proprietaire_user", portal: "PROPRIETAIRE" },
    { storageKey: "gestimmo_locataire_user", portal: "LOCATAIRE" },
  ];

  sessionChecks.forEach(({ storageKey, portal }) => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const u = JSON.parse(raw);
      if (!u || !u.name) return;
      const resolved = resolveConnectionCategory(portal, u.role);
      const contextParts = [u.unit, u.property].filter((v) => v && v !== "-");
      recordConnectionEvent({
        companyId: u.companyId || u.company_id,
        userId: u.id,
        userName: u.name,
        userLogin: u.login || u.email || u.phone || "",
        userPhone: u.phone || "",
        userType: resolved.userType,
        roleLabel: resolved.roleLabel,
        portal: resolved.portalPath,
        contextInfo: contextParts.length > 0 ? contextParts.join(" • ") : undefined,
        action: "CONNEXION",
        status: "SUCCÈS",
      });
    } catch {}
  });

  return getConnectionHistory();
}

/**
 * Efface l'historique des connexions de l'agence courante.
 */
export function clearConnectionHistory(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CONNECTION_HISTORY_STORAGE_KEY, JSON.stringify([]));
    window.dispatchEvent(new Event("gestimmo_connection_history_updated"));
    window.dispatchEvent(new Event("storage"));
  } catch (e) {
    console.error("Erreur suppression historique connexions:", e);
  }
}

/**
 * Formate une date ISO en date/heure française lisible + temps relatif.
 */
export function formatConnectionTimestamp(isoStr: string): {
  dateFormatted: string;
  timeFormatted: string;
  relative: string;
} {
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) {
    return { dateFormatted: "—", timeFormatted: "", relative: "" };
  }

  const dateFormatted = d.toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const timeFormatted = d.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });

  const diffMs = Date.now() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  let relative = "";
  if (diffMin < 1) relative = "À l'instant";
  else if (diffMin < 60) relative = `Il y a ${diffMin} min`;
  else if (diffMin < 1440) {
    const hours = Math.floor(diffMin / 60);
    relative = `Il y a ${hours} h`;
  } else {
    const days = Math.floor(diffMin / 1440);
    relative = days === 1 ? "Hier" : `Il y a ${days} jours`;
  }

  return { dateFormatted, timeFormatted, relative };
}
