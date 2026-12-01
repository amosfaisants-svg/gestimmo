/**
 * portalSettings.ts - GESTIMMO
 * Gestion de la visibilité des fonctionnalités pour les espaces portails (ex: Espace Propriétaire)
 */

export const STORAGE_KEY_SHOW_PENDING_RENTS = "gestimmo_portal_show_pending_rents";
export const STORAGE_KEY_TENANT_ONLINE_PAYMENT = "gestimmo_portal_tenant_online_payment";

/**
 * Vérifie si l'onglet / bouton "Loyers en attente de reversement" doit être visible pour un propriétaire donné.
 * Priorité :
 * 1. Configuration spécifique au propriétaire (owner.showPendingRents) si définie (true ou false)
 * 2. Configuration globale de l'agence (gestimmo_portal_show_pending_rents dans localStorage)
 * 3. Valeur par défaut : true (visible)
 */
export function isPendingRentsVisibleForOwner(owner?: any): boolean {
  // 1. Spécifique au propriétaire
  if (owner) {
    if (owner.showPendingRents === true || owner.showPendingRents === "true") return true;
    if (owner.showPendingRents === false || owner.showPendingRents === "false") return false;
    if (owner.portalPermissions?.canViewPendingRents !== undefined) {
      return Boolean(owner.portalPermissions.canViewPendingRents);
    }
  }

  // 2. Configuration globale de l'administrateur
  if (typeof window !== "undefined") {
    try {
      const globalSetting = localStorage.getItem(STORAGE_KEY_SHOW_PENDING_RENTS);
      if (globalSetting !== null) {
        return globalSetting === "true";
      }
    } catch {}
  }

  // 3. Par défaut : visible
  return true;
}

/**
 * Définit la visibilité globale côté administrateur pour tous les propriétaires
 */
export function setGlobalPendingRentsVisibility(visible: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY_SHOW_PENDING_RENTS, String(visible));
    window.dispatchEvent(new Event("gestimmo_portal_settings_updated"));
    window.dispatchEvent(new Event("storage"));
  } catch (e) {
    console.error("Erreur lors de la mise à jour des paramètres du portail:", e);
  }
}

/**
 * Récupère le réglage global actuel
 */
export function getGlobalPendingRentsVisibility(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const val = localStorage.getItem(STORAGE_KEY_SHOW_PENDING_RENTS);
    if (val !== null) return val === "true";
  } catch {}
  return true;
}

/**
 * Définit la visibilité individuelle pour un propriétaire spécifique
 */
export function setOwnerPendingRentsVisibility(ownerId: string, visible: boolean | null): void {
  if (typeof window === "undefined" || !ownerId) return;
  try {
    const stored = localStorage.getItem("gestimmo_proprietaires");
    if (stored) {
      const owners = JSON.parse(stored);
      const updated = owners.map((o: any) => {
        if (o.id === ownerId || String(o.id) === String(ownerId)) {
          return {
            ...o,
            showPendingRents: visible,
          };
        }
        return o;
      });
      localStorage.setItem("gestimmo_proprietaires", JSON.stringify(updated));
      window.dispatchEvent(new Event("gestimmo_portal_settings_updated"));
      window.dispatchEvent(new Event("storage"));
    }
  } catch (e) {
    console.error("Erreur mise à jour propriétaire:", e);
  }
}

/**
 * Récupère l'état global du paiement en ligne pour l'Espace Locataire (défaut : activé)
 */
export function getGlobalTenantOnlinePaymentEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const val = localStorage.getItem(STORAGE_KEY_TENANT_ONLINE_PAYMENT);
    if (val !== null) return val === "true";
  } catch {}
  return true;
}

/**
 * Active ou désactive globalement le paiement en ligne dans l'Espace Locataire
 */
export function setGlobalTenantOnlinePaymentEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY_TENANT_ONLINE_PAYMENT, String(enabled));
    window.dispatchEvent(new Event("gestimmo_portal_settings_updated"));
    window.dispatchEvent(new Event("storage"));
  } catch (e) {
    console.error("Erreur mise à jour paramètre paiement en ligne locataire:", e);
  }
}

/**
 * Vérifie si le paiement en ligne est activé pour un locataire donné.
 * Priorité :
 * 1. Configuration spécifique au locataire (tenant.onlinePaymentEnabled) si explicitement définie (true ou false)
 * 2. Configuration globale de l'administrateur (gestimmo_portal_tenant_online_payment)
 * 3. Valeur par défaut : true (activé)
 */
export function isOnlinePaymentEnabledForTenant(tenant?: any): boolean {
  // 1. Vérifier sur l'objet locataire passé en paramètre
  if (tenant) {
    if (tenant.onlinePaymentEnabled === true || tenant.onlinePaymentEnabled === "true") return true;
    if (tenant.onlinePaymentEnabled === false || tenant.onlinePaymentEnabled === "false") return false;
  }

  // 2. Vérifier aussi dans la liste gestimmo_locataires (si la session locataire n'a pas été rechargée)
  if (tenant && typeof window !== "undefined") {
    try {
      const stored = localStorage.getItem("gestimmo_locataires");
      if (stored) {
        const list = JSON.parse(stored);
        if (Array.isArray(list)) {
          const tId = tenant.id ? String(tenant.id).trim() : "";
          const tName = tenant.name ? String(tenant.name).trim().toLowerCase() : "";
          const matched = list.find(
            (item: any) =>
              item &&
              ((tId && item.id && String(item.id).trim() === tId) ||
                (tName && item.name && String(item.name).trim().toLowerCase() === tName))
          );
          if (matched) {
            if (matched.onlinePaymentEnabled === true || matched.onlinePaymentEnabled === "true") return true;
            if (matched.onlinePaymentEnabled === false || matched.onlinePaymentEnabled === "false") return false;
          }
        }
      }
    } catch {}
  }

  // 3. Configuration globale de l'administrateur
  return getGlobalTenantOnlinePaymentEnabled();
}

/**
 * Définit l'activation individuelle du paiement en ligne pour un locataire spécifique
 * Passer null pour réinitialiser et suivre le réglage global de l'agence.
 */
export function setTenantOnlinePaymentEnabled(tenantId: string, enabled: boolean | null): void {
  if (typeof window === "undefined" || !tenantId) return;
  try {
    const stored = localStorage.getItem("gestimmo_locataires");
    if (stored) {
      const tenants = JSON.parse(stored);
      if (Array.isArray(tenants)) {
        const updated = tenants.map((t: any) => {
          if (t && (t.id === tenantId || String(t.id) === String(tenantId))) {
            if (enabled === null) {
              const copy = { ...t };
              delete copy.onlinePaymentEnabled;
              return copy;
            }
            return {
              ...t,
              onlinePaymentEnabled: enabled,
            };
          }
          return t;
        });
        localStorage.setItem("gestimmo_locataires", JSON.stringify(updated));
        window.dispatchEvent(new Event("gestimmo_portal_settings_updated"));
        window.dispatchEvent(new Event("storage"));
      }
    }
  } catch (e) {
    console.error("Erreur mise à jour paiement en ligne locataire:", e);
  }
}
