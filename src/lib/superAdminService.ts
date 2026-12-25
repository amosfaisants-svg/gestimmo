import { supabase } from "./supabase";
import { isSupabaseConfigured, DEFAULT_COMPANY_ID, invalidateDatabaseCache } from "./dataService";
import { saveStoredVaultCredential, getStoredVaultCredential } from "./authSession";
import { getDefaultPermissions, saveCompanyUsersForAgency } from "./companyCredentials";

export type SaaSPlanType = "Essai Gratuit" | "Starter" | "Professionnel" | "Entreprise";
export type SaaSAgencyStatus = "Actif" | "En essai" | "Suspendu" | "Expiré";

export interface SaaSPlanConfig {
  name: SaaSPlanType;
  monthlyPrice: number;
  maxUnits: number | "Illimité";
  maxUsers: number | "Illimité";
  description: string;
}

export const SAAS_PLANS: Record<SaaSPlanType, SaaSPlanConfig> = {
  "Essai Gratuit": {
    name: "Essai Gratuit",
    monthlyPrice: 0,
    maxUnits: 15,
    maxUsers: 2,
    description: "Période d'essai gratuite de 14 jours",
  },
  Starter: {
    name: "Starter",
    monthlyPrice: 9900,
    maxUnits: 15,
    maxUsers: 1,
    description: "Pour les propriétaires indépendants et petites agences",
  },
  Professionnel: {
    name: "Professionnel",
    monthlyPrice: 24900,
    maxUnits: "Illimité",
    maxUsers: 5,
    description: "Pour les agences immobilières et syndics",
  },
  Entreprise: {
    name: "Entreprise",
    monthlyPrice: 75000,
    maxUnits: "Illimité",
    maxUsers: "Illimité",
    description: "Pour les grands groupes immobiliers (Marque blanche & API)",
  },
};

export interface SaaSAgency {
  id: string;
  name: string;
  adminName: string;
  email: string;
  phone: string;
  address?: string;
  login: string;
  password: string;
  plan: SaaSPlanType;
  monthlyFee: number;
  status: SaaSAgencyStatus;
  createdAt: string;
  subscriptionEndDate: string;
  propertiesCount: number;
  unitsCount: number;
  tenantsCount: number;
  usersCount: number;
  totalRevenueCollected: number;
  showSuperAdminMenu?: boolean;
}

export interface SaaSSubscriptionPayment {
  id: string;
  agencyId: string;
  agencyName: string;
  plan: SaaSPlanType;
  amount: number;
  period: string;
  paymentMethod: "Mobile Money" | "Virement" | "Carte Bancaire" | "Espèces";
  status: "Payé" | "En attente";
  date: string;
}

export interface SuperAdminCredentials {
  id: string;
  name: string;
  email: string;
  phone: string;
  login: string;
  password: string;
  role: "Super Administrateur SaaS";
}

const SUPER_ADMIN_STORAGE_KEY = "gestimmo_saas_super_admin";
const AGENCIES_STORAGE_KEY = "gestimmo_saas_agencies";
const SAAS_PAYMENTS_STORAGE_KEY = "gestimmo_saas_payments";

export const DEFAULT_SUPER_ADMIN: SuperAdminCredentials = {
  id: "SAAS-FOUNDER-001",
  name: "NGBONTTI - Fondateur GESTIMMO",
  email: "admin@gestimmo.ci",
  phone: "+225 07 00 00 00 00",
  login: "admin@gestimmo.ci",
  password: "SuperAdmin2026!",
  role: "Super Administrateur SaaS",
};

export function getSuperAdminCredentials(): SuperAdminCredentials {
  if (typeof window === "undefined") return DEFAULT_SUPER_ADMIN;
  try {
    const raw = localStorage.getItem(SUPER_ADMIN_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.login && parsed.password) {
        return parsed;
      }
    }
  } catch (e) {
    console.error("Erreur lecture SuperAdmin:", e);
  }
  localStorage.setItem(SUPER_ADMIN_STORAGE_KEY, JSON.stringify(DEFAULT_SUPER_ADMIN));
  return DEFAULT_SUPER_ADMIN;
}

export function saveSuperAdminCredentials(creds: Partial<SuperAdminCredentials>): SuperAdminCredentials {
  const current = getSuperAdminCredentials();
  const updated: SuperAdminCredentials = {
    ...current,
    ...creds,
    login: (creds.login || creds.email || current.login).trim(),
    email: (creds.email || creds.login || current.email).trim(),
  };
  if (typeof window !== "undefined") {
    localStorage.setItem(SUPER_ADMIN_STORAGE_KEY, JSON.stringify(updated));
    saveStoredVaultCredential("equipe", updated.id, {
      login: updated.login,
      email: updated.email,
      password: updated.password,
    });
  }
  return updated;
}

export function authenticateSuperAdmin(loginInput: string, passwordInput: string): SuperAdminCredentials | null {
  const admin = getSuperAdminCredentials();
  const cleanLogin = loginInput.trim().toLowerCase();
  const matchesLogin =
    cleanLogin === admin.login.toLowerCase() ||
    cleanLogin === admin.email.toLowerCase() ||
    cleanLogin === "superadmin" ||
    cleanLogin === "superadmin@gestimmo.ci";

  if (matchesLogin && passwordInput === admin.password) {
    return admin;
  }
  return null;
}

const DEFAULT_AGENCIES: SaaSAgency[] = [
  {
    id: DEFAULT_COMPANY_ID,
    name: "ImmoGestion Pro CI (Agence Principale)",
    adminName: "NGBONTTI",
    email: "direction@immogestion-pro.ci",
    phone: "+225 07 01 02 03 04",
    address: "Abidjan, Cocody Riviera",
    login: "direction@immogestion-pro.ci",
    password: "Admin1234!",
    plan: "Professionnel",
    monthlyFee: 24900,
    status: "Actif",
    createdAt: "2026-01-15",
    subscriptionEndDate: "2027-01-15",
    propertiesCount: 2,
    unitsCount: 12,
    tenantsCount: 12,
    usersCount: 4,
    totalRevenueCollected: 249000,
  },
];

const DEFAULT_SAAS_PAYMENTS: SaaSSubscriptionPayment[] = [
  {
    id: "SUB-PAY-001",
    agencyId: DEFAULT_COMPANY_ID,
    agencyName: "ImmoGestion Pro CI (Agence Principale)",
    plan: "Professionnel",
    amount: 24900,
    period: "Octobre 2026",
    paymentMethod: "Mobile Money",
    status: "Payé",
    date: "2026-10-01",
  },
];

export function getSaaSAgencies(): SaaSAgency[] {
  if (typeof window === "undefined") return DEFAULT_AGENCIES;
  try {
    const raw = localStorage.getItem(AGENCIES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.error("Erreur lecture agences SaaS:", e);
  }
  localStorage.setItem(AGENCIES_STORAGE_KEY, JSON.stringify(DEFAULT_AGENCIES));
  return DEFAULT_AGENCIES;
}

export function saveSaaSAgencies(agencies: SaaSAgency[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(AGENCIES_STORAGE_KEY, JSON.stringify(agencies));
  window.dispatchEvent(new Event("gestimmo_saas_agencies_updated"));
}

export function getSaaSPayments(): SaaSSubscriptionPayment[] {
  if (typeof window === "undefined") return DEFAULT_SAAS_PAYMENTS;
  try {
    const raw = localStorage.getItem(SAAS_PAYMENTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.error("Erreur lecture paiements SaaS:", e);
  }
  localStorage.setItem(SAAS_PAYMENTS_STORAGE_KEY, JSON.stringify(DEFAULT_SAAS_PAYMENTS));
  return DEFAULT_SAAS_PAYMENTS;
}

export function saveSaaSPayments(payments: SaaSSubscriptionPayment[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(SAAS_PAYMENTS_STORAGE_KEY, JSON.stringify(payments));
}

/**
 * Synchronise les agences et statistiques réelles depuis Supabase (`companies`, `properties`, `units`, `tenants`, `profiles`)
 */
export async function syncAgenciesWithSupabase(): Promise<SaaSAgency[]> {
  const localAgencies = getSaaSAgencies();
  if (!isSupabaseConfigured()) return localAgencies;

  try {
    const [companiesRes, propsRes, unitsRes, tenantsRes, profilesRes] = await Promise.all([
      supabase.from("companies").select("*"),
      supabase.from("properties").select("id, company_id"),
      supabase.from("units").select("id, property_id"),
      supabase.from("tenants").select("id, company_id"),
      supabase.from("profiles").select("id, company_id, full_name, email, phone, role, permissions"),
    ]);

    const dbCompanies: any[] = companiesRes.data || [];
    const dbProps: any[] = propsRes.data || [];
    const dbUnits: any[] = unitsRes.data || [];
    const dbTenants: any[] = tenantsRes.data || [];
    const dbProfiles: any[] = profilesRes.data || [];

    const mergedMap = new Map<string, SaaSAgency>();
    const dbCompanyIds = new Set(dbCompanies.map((c) => c.id));
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    localAgencies.forEach((ag) => {
      // Si la table companies a répondu, retirer les agences UUID locales qui n'existent plus dans Supabase
      if (
        !companiesRes.error &&
        dbCompanies.length > 0 &&
        ag.id !== DEFAULT_COMPANY_ID &&
        uuidPattern.test(ag.id) &&
        !dbCompanyIds.has(ag.id)
      ) {
        return;
      }
      mergedMap.set(ag.id, { ...ag });
    });

    dbCompanies.forEach((comp) => {
      const existing = mergedMap.get(comp.id);
      const compProps = dbProps.filter((p) => p.company_id === comp.id || (!p.company_id && comp.id === DEFAULT_COMPANY_ID));
      const compPropIds = new Set(compProps.map((p) => p.id));
      const compUnits = dbUnits.filter((u) => u.property_id && compPropIds.has(u.property_id));
      const compTenants = dbTenants.filter((t) => t.company_id === comp.id || (!t.company_id && comp.id === DEFAULT_COMPANY_ID));
      const compProfiles = dbProfiles.filter((pr) => pr.company_id === comp.id || (!pr.company_id && comp.id === DEFAULT_COMPANY_ID));
      const adminProfile = compProfiles.find((pr) => (pr.role || "").toUpperCase().includes("ADMIN")) || compProfiles[0];

      const rawPlan = (comp.subscription_plan || existing?.plan || "Professionnel") as SaaSPlanType;
      const validPlan: SaaSPlanType = SAAS_PLANS[rawPlan] ? rawPlan : "Professionnel";
      const vaultCreds = getStoredVaultCredential("equipe", comp.id);

      if (existing) {
        const syncedPass = adminProfile?.permissions?.password || existing.password;
        const syncedShowSuperAdmin =
          adminProfile?.permissions?.showSuperAdminMenu !== undefined
            ? Boolean(adminProfile.permissions.showSuperAdminMenu)
            : Boolean(existing.showSuperAdminMenu);
        if (existing.password && adminProfile && !adminProfile.permissions?.password) {
          (supabase.from("profiles") as any)
            .update({
              permissions: {
                ...(adminProfile.permissions || {}),
                all: true,
                password: existing.password,
                showSuperAdminMenu: syncedShowSuperAdmin,
              },
            })
            .eq("id", adminProfile.id)
            .then(() => { })
            .catch(() => { });
        }
        mergedMap.set(comp.id, {
          ...existing,
          name: comp.name || existing.name,
          email: comp.email || existing.email,
          phone: comp.phone || existing.phone,
          address: comp.address || existing.address,
          plan: validPlan,
          monthlyFee: SAAS_PLANS[validPlan].monthlyPrice,
          password: syncedPass,
          showSuperAdminMenu: syncedShowSuperAdmin,
          propertiesCount: compProps.length,
          unitsCount: compUnits.length,
          tenantsCount: compTenants.length,
          usersCount: Math.max(compProfiles.length, existing.usersCount || 1),
        });
      } else {
        const createdDate = comp.created_at ? comp.created_at.slice(0, 10) : new Date().toISOString().slice(0, 10);
        const endDateObj = new Date(createdDate);
        endDateObj.setDate(endDateObj.getDate() + 30);
        const remotePassword = adminProfile?.permissions?.password || vaultCreds?.password || "Agence1234!";
        const remoteShowSuperAdmin = Boolean(adminProfile?.permissions?.showSuperAdminMenu);

        mergedMap.set(comp.id, {
          id: comp.id,
          name: comp.name,
          adminName: adminProfile?.full_name || "Administrateur Agence",
          email: comp.email || adminProfile?.email || "",
          phone: comp.phone || adminProfile?.phone || "",
          address: comp.address || "Côte d'Ivoire",
          login: vaultCreds?.login || comp.email || adminProfile?.email || "",
          password: remotePassword,
          showSuperAdminMenu: remoteShowSuperAdmin,
          plan: validPlan,
          monthlyFee: SAAS_PLANS[validPlan].monthlyPrice,
          status: "Actif",
          createdAt: createdDate,
          subscriptionEndDate: endDateObj.toISOString().slice(0, 10),
          propertiesCount: compProps.length,
          unitsCount: compUnits.length,
          tenantsCount: compTenants.length,
          usersCount: Math.max(compProfiles.length, 1),
          totalRevenueCollected: SAAS_PLANS[validPlan].monthlyPrice,
        });
      }
    });

    // Mettre à jour les compteurs de l'agence principale même si elle n'est pas encore dans companies
    if (mergedMap.has(DEFAULT_COMPANY_ID)) {
      const mainAg = mergedMap.get(DEFAULT_COMPANY_ID)!;
      const mainProps = dbProps.filter((p) => !p.company_id || p.company_id === DEFAULT_COMPANY_ID);
      const mainPropIds = new Set(mainProps.map((p) => p.id));
      const mainUnits = dbUnits.filter((u) => (u.property_id && mainPropIds.has(u.property_id)) || !u.company_id || u.company_id === DEFAULT_COMPANY_ID);
      const mainTenants = dbTenants.filter((t) => !t.company_id || t.company_id === DEFAULT_COMPANY_ID);
      if (mainProps.length > 0 || mainTenants.length > 0) {
        mainAg.propertiesCount = mainProps.length;
        mainAg.unitsCount = mainUnits.length;
        mainAg.tenantsCount = mainTenants.length;
      }
    }

    // Pour toutes les autres agences locales qui ne sont pas l'agence principale, calculer strictement leurs propres biens
    mergedMap.forEach((ag, agId) => {
      if (agId !== DEFAULT_COMPANY_ID) {
        const agProps = dbProps.filter((p) => p.company_id === agId);
        const agPropIds = new Set(agProps.map((p) => p.id));
        const agUnits = dbUnits.filter((u) => (u.property_id && agPropIds.has(u.property_id)) || u.company_id === agId);
        const agTenants = dbTenants.filter((t) => t.company_id === agId);
        ag.propertiesCount = agProps.length;
        ag.unitsCount = agUnits.length;
        ag.tenantsCount = agTenants.length;
      }
    });

    const updatedList = Array.from(mergedMap.values());
    saveSaaSAgencies(updatedList);
    return updatedList;
  } catch (err) {
    console.error("Erreur syncAgenciesWithSupabase:", err);
    return localAgencies;
  }
}

/**
 * Crée une nouvelle agence cliente (depuis /inscription ou depuis /super-admin)
 * et enregistre ses accès Administrateur pour qu'elle puisse se connecter sur /connexion.
 */
export async function registerNewSaaSAgency(input: {
  companyName: string;
  adminName: string;
  email: string;
  phone: string;
  password: string;
  plan?: SaaSPlanType;
  status?: SaaSAgencyStatus;
  address?: string;
}): Promise<SaaSAgency> {
  const plan: SaaSPlanType = input.plan || "Essai Gratuit";
  const status: SaaSAgencyStatus = input.status || (plan === "Essai Gratuit" ? "En essai" : "Actif");
  const today = new Date();
  const endDate = new Date(today);
  endDate.setDate(endDate.getDate() + (plan === "Essai Gratuit" ? 14 : 30));

  const newAgencyId =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `AG-${Date.now()}`;

  const cleanEmail = input.email.trim().toLowerCase();
  const cleanPhone = input.phone.trim();

  const newAgency: SaaSAgency = {
    id: newAgencyId,
    name: input.companyName.trim(),
    adminName: input.adminName.trim(),
    email: cleanEmail,
    phone: cleanPhone,
    address: input.address || "Abidjan, Côte d'Ivoire",
    login: cleanEmail,
    password: input.password,
    plan,
    monthlyFee: SAAS_PLANS[plan].monthlyPrice,
    status,
    createdAt: today.toISOString().slice(0, 10),
    subscriptionEndDate: endDate.toISOString().slice(0, 10),
    propertiesCount: 0,
    unitsCount: 0,
    tenantsCount: 0,
    usersCount: 1,
    totalRevenueCollected: plan === "Essai Gratuit" ? 0 : SAAS_PLANS[plan].monthlyPrice,
  };

  // 1. Sauvegarder dans la liste des agences SaaS
  const agencies = getSaaSAgencies();
  const filtered = agencies.filter((a) => a.email.toLowerCase() !== cleanEmail);
  saveSaaSAgencies([newAgency, ...filtered]);

  // 2. Sauvegarder dans le Vault d'authentification
  saveStoredVaultCredential("equipe", newAgencyId, {
    login: cleanEmail,
    email: cleanEmail,
    password: input.password,
  });

  const adminProfileId =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `USR-${Date.now().toString().slice(-4)}`;

  // 3. Enregistrer UNIQUEMENT l'administrateur de cette nouvelle agence (aucun utilisateur existant d'une autre agence)
  if (typeof window !== "undefined") {
    try {
      const newAdminUser = {
        id: adminProfileId,
        companyId: newAgencyId,
        companyName: newAgency.name,
        name: newAgency.adminName,
        email: cleanEmail,
        phone: cleanPhone,
        login: cleanEmail,
        password: input.password,
        role: "Administrateur" as const,
        status: (status === "Suspendu" ? "Inactif" : "Actif") as "Actif" | "Inactif",
        dateAdded: today.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }),
        permissions: getDefaultPermissions("Administrateur"),
      };
      saveCompanyUsersForAgency(newAgencyId, [newAdminUser]);

      // Initialiser un espace de travail 100 % vierge pour cette nouvelle agence
      const emptyWorkspace = {
        gestimmo_proprietaires: "[]",
        gestimmo_biens: "[]",
        gestimmo_logements: "[]",
        gestimmo_locataires: "[]",
        gestimmo_baux: "[]",
        gestimmo_paiements: "[]",
        gestimmo_reversements: "[]",
        gestimmo_incidents: "[]",
        gestimmo_preavis: "[]",
        gestimmo_equipe: JSON.stringify([
          {
            id: adminProfileId,
            companyId: newAgencyId,
            name: newAgency.adminName,
            role: "Super Admin",
            phone: cleanPhone,
            email: cleanEmail,
            login: cleanEmail,
            password: input.password,
            status: status === "Suspendu" ? "Inactif" : "Actif",
            propertiesCount: 0,
            performance: 0,
            collected: 0,
            assignedLogements: [],
            gerantPermissions: {
              canViewReceipts: true,
              canManageContracts: true,
              canManageDocuments: true,
              canManageLogements: true,
            },
          },
        ]),
        gestimmo_notifications: "[]",
        gestimmo_messages: "[]",
        gestimmo_connection_history: "[]",
        gestimmo_company_info: JSON.stringify({
          name: newAgency.name,
          email: cleanEmail,
          phone: cleanPhone,
          address: newAgency.address || "Abidjan, Côte d'Ivoire",
          logo: "",
        }),
        gestimmo_bank_info: JSON.stringify({
          companyId: newAgencyId,
          bankName: "",
          iban: "",
          bic: "",
          accountOwner: newAgency.name,
          waveMerchant: cleanPhone,
          orangeMoney: cleanPhone,
          note: "Mentions légales figurant sur les reçus de paiement et avis d'échéance.",
        }),
      };
      localStorage.setItem(`gestimmo_workspace_${newAgencyId}`, JSON.stringify(emptyWorkspace));
    } catch (e) {
      console.error("Erreur ajout utilisateur agence:", e);
    }
  }

  // 4. Persister dans Supabase si configuré
  if (isSupabaseConfigured()) {
    try {
      await (supabase.from("companies") as any).upsert({
        id: newAgencyId,
        name: newAgency.name,
        email: cleanEmail,
        phone: cleanPhone,
        address: newAgency.address || null,
        subscription_plan: plan,
      });

      await (supabase.from("profiles") as any).upsert({
        id: adminProfileId,
        company_id: newAgencyId,
        full_name: newAgency.adminName,
        email: cleanEmail,
        phone: cleanPhone,
        role: "ADMINISTRATEUR",
        permissions: {
          ...getDefaultPermissions("Administrateur"),
          all: true,
          password: input.password,
          status: status === "Suspendu" ? "Inactif" : "Actif",
        },
      });
    } catch (err) {
      console.error("Erreur sauvegarde Supabase nouvelle agence:", err);
    }
  }

  return newAgency;
}

/**
 * Vérifie si l'agence associée à un utilisateur est suspendue ou expirée
 */
export function isAgencySuspendedForUser(loginOrEmail: string): { suspended: boolean; agencyName?: string } {
  const clean = (loginOrEmail || "").trim().toLowerCase();
  if (!clean) return { suspended: false };

  const agencies = getSaaSAgencies();
  const matched = agencies.find(
    (ag) =>
      ag.email.toLowerCase() === clean ||
      ag.login.toLowerCase() === clean
  );

  if (matched && (matched.status === "Suspendu" || matched.status === "Expiré")) {
    return { suspended: true, agencyName: matched.name };
  }
  return { suspended: false };
}

/**
 * Vérifie si le Super-Admin a autorisé l'affichage du bouton "Console Super-Admin SaaS"
 * dans le menu de l'espace d'administration de cette agence.
 */
export function isSuperAdminMenuAllowedForAgency(companyId?: string, emailOrLogin?: string): boolean {
  if (typeof window === "undefined") return false;
  const agencies = getSaaSAgencies();
  const cleanId = (companyId || "").trim();
  const cleanEmail = (emailOrLogin || "").trim().toLowerCase();

  const matched = agencies.find((ag) => {
    if (cleanId && ag.id === cleanId) return true;
    if (cleanEmail && (ag.email.toLowerCase() === cleanEmail || ag.login.toLowerCase() === cleanEmail)) return true;
    return false;
  });

  return Boolean(matched?.showSuperAdminMenu);
}

/**
 * Active ou désactive l'affichage du bouton "Console Super-Admin SaaS" pour une agence donnée
 * depuis la colonne "Actions Super-Admin".
 */
export async function toggleAgencySuperAdminMenuAccess(agencyId: string): Promise<SaaSAgency[]> {
  const agencies = getSaaSAgencies();
  let nextValue = false;
  let targetEmail = "";

  const updated = agencies.map((ag) => {
    if (ag.id === agencyId) {
      nextValue = !Boolean(ag.showSuperAdminMenu);
      targetEmail = ag.email;
      return { ...ag, showSuperAdminMenu: nextValue };
    }
    return ag;
  });

  saveSaaSAgencies(updated);

  if (isSupabaseConfigured()) {
    try {
      const { data: profiles } = await (supabase.from("profiles") as any)
        .select("id, permissions, company_id, email")
        .or(`company_id.eq.${agencyId}${targetEmail ? `,email.eq.${targetEmail}` : ""}`);

      if (Array.isArray(profiles) && profiles.length > 0) {
        for (const prof of profiles) {
          const nextPerms = {
            ...(prof.permissions || {}),
            showSuperAdminMenu: nextValue,
          };
          const res = await fetch("/api/admin/db-mutate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "update_profile",
              id: prof.id,
              updates: { permissions: nextPerms },
            }),
            cache: "no-store",
          }).catch(() => null);
          if (!res || !res.ok) {
            await (supabase.from("profiles") as any)
              .update({ permissions: nextPerms })
              .eq("id", prof.id);
          }
        }
      }
    } catch (e) {
      console.warn("Erreur mise à jour showSuperAdminMenu dans Supabase:", e);
    }
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("gestimmo_company_updated"));
    window.dispatchEvent(new Event("storage"));
  }

  return updated;
}

/**
 * Supprime définitivement une agence SaaS (Supabase companies + tables liées + localStorage + utilisateurs).
 */
export async function deleteSaaSAgency(agencyId: string): Promise<{ ok: boolean; error?: string }> {
  if (!agencyId) return { ok: false, error: "Identifiant d'agence manquant." };

  let remoteOk = true;
  let remoteError: string | undefined;

  if (isSupabaseConfigured() && typeof window !== "undefined") {
    try {
      const res = await fetch("/api/admin/db-mutate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_company", id: agencyId }),
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        remoteOk = false;
        remoteError = data?.error || `Erreur serveur (HTTP ${res.status})`;
        // Repli direct si la route serveur échoue
        const { error } = await (supabase.from("companies") as any).delete().eq("id", agencyId);
        if (!error) {
          remoteOk = true;
          remoteError = undefined;
        }
      }
    } catch (err: any) {
      remoteOk = false;
      remoteError = err?.message || "Erreur réseau lors de la suppression de l'agence.";
    }
  }

  if (!remoteOk) {
    return { ok: false, error: remoteError || "Impossible de supprimer l'agence dans Supabase." };
  }

  if (typeof window !== "undefined") {
    // 1. Retirer de la liste des agences SaaS
    const agencies = getSaaSAgencies();
    const updated = agencies.filter((a) => a.id !== agencyId);
    saveSaaSAgencies(updated);

    // 2. Supprimer le workspace local isolé de cette agence
    try {
      localStorage.removeItem(`gestimmo_workspace_${agencyId}`);
      localStorage.removeItem(`gestimmo_bank_info_${agencyId}`);
    } catch {}

    // 3. Retirer les utilisateurs locaux appartenant à cette agence
    try {
      const rawUsers = localStorage.getItem("gestimmo_company_users");
      if (rawUsers) {
        const users = JSON.parse(rawUsers);
        if (Array.isArray(users)) {
          const cleaned = users.filter((u: any) => u.companyId !== agencyId && u.company_id !== agencyId);
          localStorage.setItem("gestimmo_company_users", JSON.stringify(cleaned));
        }
      }
    } catch {}

    invalidateDatabaseCache();
    window.dispatchEvent(new Event("storage"));
  }

  return { ok: remoteOk, error: remoteError };
}

/**
 * Met à jour le plan d'abonnement d'une agence côté Supabase (companies.subscription_plan).
 */
export async function updateSaaSAgencyInSupabase(
  agencyId: string,
  updates: { subscription_plan?: string; name?: string; email?: string; phone?: string; address?: string }
): Promise<boolean> {
  if (!isSupabaseConfigured() || typeof window === "undefined") return false;
  try {
    const res = await fetch("/api/admin/db-mutate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update_company", id: agencyId, updates }),
      cache: "no-store",
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok) {
      invalidateDatabaseCache();
      return true;
    }
  } catch {}
  return false;
}


