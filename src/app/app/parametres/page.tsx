"use client";

import { useState, useEffect, useRef } from "react";
import { 
  Save, 
  Building, 
  FileText, 
  Users, 
  CreditCard, 
  Upload, 
  Plus, 
  Trash2, 
  Edit3, 
  Shield, 
  Mail, 
  Phone, 
  X, 
  Check, 
  CheckCircle2, 
  AlertCircle,
  Key,
  Lock,
  UserPlus,
  Copy,
  Eye,
  Sliders,
  Download,
  Power,
  Database,
  Archive,
  RefreshCw,
  FileJson,
  AlertTriangle,
  HardDrive,
  CheckSquare,
  History,
  EyeOff,
  Loader2,
  Globe
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { 
  getAllStoredFiles, 
  restoreStoredFiles 
} from "@/lib/storage";
export type { CustomDocumentTemplate } from "@/lib/storage";
import {
  syncRestoredDataToSupabase,
  isSupabaseConfigured,
  DEFAULT_COMPANY_ID,
  fetchProfiles,
  createProfile,
  updateProfile,
  deleteProfile,
  invalidateDatabaseCache,
} from "@/lib/dataService";
import { supabase } from "@/lib/supabase";
import { usePermissions } from "@/hooks/usePermissions";
import { AccessDeniedCard } from "@/components/ui/AccessDeniedCard";
import {
  UserAccount,
  UserPermissionRights,
  ModulePermissions,
  getDefaultPermissions,
  getCompanyUsersForAgency,
  saveCompanyUsersForAgency,
} from "@/lib/companyCredentials";
import { cn } from "@/lib/utils";
import { getStoredCompanyInfo, saveStoredCompanyInfo, fetchCompanyFromSupabase, CompanyInfo, defaultCompanyInfo } from "@/lib/companyInfo";
import { getActiveCompanyId, getPortalSession } from "@/lib/authSession";
import {
  getGlobalPendingRentsVisibility,
  setGlobalPendingRentsVisibility,
  getGlobalTenantOnlinePaymentEnabled,
  setGlobalTenantOnlinePaymentEnabled,
} from "@/lib/portalSettings";

export type { UserAccount } from "@/lib/companyCredentials";

const mapDbRoleToUiRole = (dbRole?: string | null): UserAccount["role"] => {
  const r = (dbRole || "").toUpperCase();
  if (r.includes("ADMIN")) return "Administrateur";
  if (r.includes("COMPTA")) return "Comptable";
  if (r.includes("AGENT") || r.includes("TERRAIN")) return "Agent de terrain";
  return "Gestionnaire";
};

const mapUiRoleToDbRole = (uiRole: UserAccount["role"]): string => {
  if (uiRole === "Administrateur") return "ADMINISTRATEUR";
  if (uiRole === "Comptable") return "COMPTABLE";
  if (uiRole === "Agent de terrain") return "AGENT_TERRAIN";
  return "GESTIONNAIRE";
};

const isUuidString = (val?: string | null): boolean =>
  Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim()));

export default function SettingsPage() {
  const { can } = usePermissions();
  const [activeTab, setActiveTab] = useState("infos");


  // Users state
  const [usersList, setUsersList] = useState<UserAccount[]>([]);
  const [isAddUserModalOpen, setIsAddUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null);
  const [userToDelete, setUserToDelete] = useState<UserAccount | null>(null);

  // Credentials Success Modal state
  const [viewedCredentials, setViewedCredentials] = useState<{
    user: UserAccount;
    isNew: boolean;
  } | null>(null);
  const [isCopied, setIsCopied] = useState(false);

  // Form states for new/edited user
  const [userName, setUserName] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [userPhone, setUserPhone] = useState("");
  const [userRole, setUserRole] = useState<UserAccount["role"]>("Gestionnaire");
  const [userStatus, setUserStatus] = useState<UserAccount["status"]>("Actif");
  const [userPermissions, setUserPermissions] = useState<UserPermissionRights>(getDefaultPermissions("Gestionnaire"));

  // Notification feedback
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setSuccessToast(msg);
    setTimeout(() => setSuccessToast(null), 3500);
  };
  const [isEditingUserCreds, setIsEditingUserCreds] = useState(false);
  const [editUserCredLogin, setEditUserCredLogin] = useState("");
  const [editUserCredPassword, setEditUserCredPassword] = useState("");
  const [isSavingUserCreds, setIsSavingUserCreds] = useState(false);

  const handleStartEditUserCreds = () => {
    if (!viewedCredentials) return;
    setEditUserCredLogin(viewedCredentials.user.login || viewedCredentials.user.email || "");
    const curPass = viewedCredentials.user.password || "";
    setEditUserCredPassword(curPass.includes("••••") ? "" : curPass);
    setIsEditingUserCreds(true);
  };

  const handleSaveUserCreds = async () => {
    if (!viewedCredentials) return;
    const cleanLogin = editUserCredLogin.trim();
    const cleanPassword = editUserCredPassword.trim();
    if (!cleanLogin) {
      alert("Veuillez renseigner un identifiant / login de connexion.");
      return;
    }
    if (!cleanPassword || cleanPassword.length < 4) {
      alert("Veuillez saisir un mot de passe d'au moins 4 caractères.");
      return;
    }

    setIsSavingUserCreds(true);
    try {
      const targetUser = viewedCredentials.user;
      if (isSupabaseConfigured() && isUuidString(targetUser.id)) {
        let preservedAssigned: string[] = [];
        try {
          const rawEq = localStorage.getItem("gestimmo_equipe");
          const eqList = rawEq ? JSON.parse(rawEq) : [];
          const eqMatch = Array.isArray(eqList) ? eqList.find((m: any) => m.id === targetUser.id) : null;
          if (Array.isArray(eqMatch?.assignedLogements)) preservedAssigned = eqMatch.assignedLogements;
        } catch {}

        const ok = await updateProfile(targetUser.id, {
          permissions: {
            ...(targetUser.permissions || getDefaultPermissions(targetUser.role)),
            assignedLogements: preservedAssigned,
            login: cleanLogin,
            password: cleanPassword,
            status: targetUser.status || "Actif",
          },
        });
        if (!ok) {
          alert("Impossible d'enregistrer les nouveaux identifiants côté serveur.");
          return;
        }
      }

      const updatedUser: UserAccount = {
        ...targetUser,
        login: cleanLogin,
        password: cleanPassword,
      };
      const updatedList = usersList.map((u) => (u.id === targetUser.id ? updatedUser : u));
      handleSaveUsersList(updatedList);

      // Synchroniser aussi gestimmo_equipe
      try {
        const rawEq = localStorage.getItem("gestimmo_equipe");
        if (rawEq) {
          const eqList = JSON.parse(rawEq);
          if (Array.isArray(eqList)) {
            localStorage.setItem(
              "gestimmo_equipe",
              JSON.stringify(
                eqList.map((m: any) =>
                  m.id === targetUser.id ? { ...m, login: cleanLogin, password: cleanPassword } : m
                )
              )
            );
          }
        }
      } catch {}

      invalidateDatabaseCache();
      setViewedCredentials({ user: updatedUser, isNew: false });
      setIsEditingUserCreds(false);
      showToast("Identifiant et mot de passe mis à jour avec succès !");
    } finally {
      setIsSavingUserCreds(false);
    }
  };
  const [isSavedCompany, setIsSavedCompany] = useState(false);
  const [isSavedBank, setIsSavedBank] = useState(false);

  // Facturation & RIB state (strictement vide par défaut côté banque, et prérempli avec nom/téléphone de l'agence active)
  const [bankInfo, setBankInfo] = useState({
    bankName: "",
    iban: "",
    bic: "",
    accountOwner: "",
    waveMerchant: "",
    orangeMoney: "",
    note: "Mentions légales figurant sur les reçus de paiement et avis d'échéance.",
  });

  // Company Info state
  const [companyInfo, setCompanyInfo] = useState<CompanyInfo>(() => {
    if (typeof window !== "undefined") {
      return getStoredCompanyInfo();
    }
    return defaultCompanyInfo;
  });
  const logoInputRef = useRef<HTMLInputElement>(null);

  const [isSavingSettings, setIsSavingSettings] = useState(false);

  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    try {
      localStorage.setItem("gestimmo_settings_active_tab", tab);
    } catch (e) {}
  };

  const handleSaveCompanyInfo = async () => {
    if (!companyInfo.name || !companyInfo.name.trim()) {
      alert("Veuillez renseigner le nom de l'entreprise.");
      return;
    }

    setIsSavingSettings(true);
    try {
      const saved = saveStoredCompanyInfo(companyInfo);
      setCompanyInfo(saved);
      setIsSavedCompany(true);
      setTimeout(() => setIsSavedCompany(false), 3000);
      showToast("Informations de l'entreprise enregistrées avec succès !");
    } catch (e) {
      console.error(e);
      showToast("Erreur lors de l'enregistrement de l'entreprise.");
    } finally {
      setTimeout(() => setIsSavingSettings(false), 200);
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast("Fichier trop volumineux. Taille max recommandée : 2MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      const base64 = event.target?.result as string;
      setCompanyInfo((prev) => ({ ...prev, logo: base64 }));
      localStorage.setItem("gestimmo_company_logo", base64);
      showToast("Logo de l'entreprise mis à jour avec succès !");
    };
    reader.readAsDataURL(file);
  };

  // Backup & Restore state
  const [lastBackupDate, setLastBackupDate] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isRestoreModalOpen, setIsRestoreModalOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<{
    appName?: string;
    version?: string;
    exportDate?: string;
    formattedDate?: string;
    storage?: Record<string, any>;
    files?: Record<string, string>;
    [key: string]: any;
  } | null>(null);

  // Portail Visibilité state (initialisé à true pour SSR, synchronisé en useEffect pour éviter les erreurs d'hydratation)
  const [showPendingRentsGlobal, setShowPendingRentsGlobal] = useState<boolean>(true);
  const [tenantOnlinePaymentGlobal, setTenantOnlinePaymentGlobal] = useState<boolean>(true);

  // Configuration GeniusPay par agence
  const [gpEnvironment, setGpEnvironment] = useState<"sandbox" | "production">("sandbox");
  const [gpBaseUrl, setGpBaseUrl] = useState<string>("https://geniuspay.ci/api/v1");
  const [gpApiKeyInput, setGpApiKeyInput] = useState<string>("");
  const [gpApiSecretInput, setGpApiSecretInput] = useState<string>("");
  const [gpWebhookSecretInput, setGpWebhookSecretInput] = useState<string>("");
  const [gpStatusInfo, setGpStatusInfo] = useState<{
    configured: boolean;
    apiKeyMasked: string;
    hasApiSecret: boolean;
    hasWebhookSecret: boolean;
    webhookUrl: string;
    source: string;
  }>({
    configured: false,
    apiKeyMasked: "",
    hasApiSecret: false,
    hasWebhookSecret: false,
    webhookUrl: "",
    source: "none",
  });
  const [gpShowSecrets, setGpShowSecrets] = useState<boolean>(false);
  const [gpSaving, setGpSaving] = useState<boolean>(false);
  const [gpLoading, setGpLoading] = useState<boolean>(false);
  const [gpWarning, setGpWarning] = useState<string | null>(null);
  const [gpCopiedWebhook, setGpCopiedWebhook] = useState<boolean>(false);

  const loadGeniusPayAgencyConfig = async () => {
    setGpLoading(true);
    try {
      const companyId = getActiveCompanyId();
      const res = await fetch(
        `/api/payments/geniuspay/config?companyId=${encodeURIComponent(companyId)}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (res.ok && data?.ok && data.config) {
        setGpEnvironment(data.config.environment === "production" ? "production" : "sandbox");
        setGpBaseUrl(data.config.baseUrl || "https://geniuspay.ci/api/v1");
        setGpStatusInfo({
          configured: Boolean(data.config.configured),
          apiKeyMasked: data.config.apiKeyMasked || "",
          hasApiSecret: Boolean(data.config.hasApiSecret),
          hasWebhookSecret: Boolean(data.config.hasWebhookSecret),
          webhookUrl: data.webhookUrl || "",
          source: data.config.source || "none",
        });
      }
    } catch (err) {
      console.warn("Impossible de charger la configuration GeniusPay:", err);
    } finally {
      setGpLoading(false);
    }
  };

  const handleSaveGeniusPayConfig = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanedApiKey = gpApiKeyInput.trim();
    if (
      cleanedApiKey &&
      (cleanedApiKey.toLowerCase().startsWith("locataire.") ||
        cleanedApiKey.toLowerCase().startsWith("proprietaire."))
    ) {
      setGpWarning(
        "Attention : votre navigateur a pré-rempli un identifiant locataire/propriétaire dans le champ Clé API. Veuillez coller votre vraie clé GeniusPay (ex: sk_sandbox_... ou pk_live_...)."
      );
      return;
    }

    setGpSaving(true);
    setGpWarning(null);
    try {
      const companyId = getActiveCompanyId();
      const res = await fetch("/api/payments/geniuspay/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          enabled: tenantOnlinePaymentGlobal,
          environment: gpEnvironment,
          baseUrl: gpBaseUrl.trim() || "https://geniuspay.ci/api/v1",
          apiKey: cleanedApiKey || undefined,
          apiSecret: gpApiSecretInput.trim() || undefined,
          webhookSecret: gpWebhookSecretInput.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        showToast(data?.error || "Erreur lors de l'enregistrement GeniusPay.");
        return;
      }

      setGpApiKeyInput("");
      setGpApiSecretInput("");
      setGpWebhookSecretInput("");
      setGpStatusInfo({
        configured: Boolean(data.config?.configured),
        apiKeyMasked: data.config?.apiKeyMasked || "",
        hasApiSecret: Boolean(data.config?.hasApiSecret),
        hasWebhookSecret: Boolean(data.config?.hasWebhookSecret),
        webhookUrl: data.webhookUrl || gpStatusInfo.webhookUrl,
        source: data.config?.source || data.savedTo || "supabase",
      });
      if (data.warning) {
        setGpWarning(data.warning);
      }
      showToast(
        `Configuration GeniusPay (${gpEnvironment === "production" ? "Production" : "Sandbox"}) enregistrée avec succès !`
      );
    } catch (err) {
      console.error("Erreur sauvegarde GeniusPay:", err);
      showToast("Erreur réseau lors de la sauvegarde GeniusPay.");
    } finally {
      setGpSaving(false);
    }
  };

  const handleCopyWebhookUrl = () => {
    if (!gpStatusInfo.webhookUrl) return;
    navigator.clipboard.writeText(gpStatusInfo.webhookUrl);
    setGpCopiedWebhook(true);
    setTimeout(() => setGpCopiedWebhook(false), 2000);
  };

  const handleTogglePendingRentsVisibility = () => {
    const nextVal = !showPendingRentsGlobal;
    setShowPendingRentsGlobal(nextVal);
    setGlobalPendingRentsVisibility(nextVal);
    showToast(
      nextVal
        ? "Visibilité activée : l'onglet 'Loyers en attente' est désormais affiché sur l'espace propriétaire."
        : "Visibilité désactivée : l'onglet 'Loyers en attente' est masqué sur l'espace propriétaire."
    );
  };

  const handleToggleTenantOnlinePayment = () => {
    const nextVal = !tenantOnlinePaymentGlobal;
    setTenantOnlinePaymentGlobal(nextVal);
    setGlobalTenantOnlinePaymentEnabled(nextVal);
    // Synchroniser aussi l'état enabled côté serveur si GeniusPay est configuré
    fetch("/api/payments/geniuspay/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        companyId: getActiveCompanyId(),
        enabled: nextVal,
      }),
    }).catch(() => {});
    showToast(
      nextVal
        ? "Paiement en ligne activé : les locataires peuvent régler leur loyer en ligne depuis leur espace."
        : "Paiement en ligne désactivé : les boutons de paiement en ligne sont masqués sur l'espace locataire."
    );
  };

  useEffect(() => {
    setShowPendingRentsGlobal(getGlobalPendingRentsVisibility());
    setTenantOnlinePaymentGlobal(getGlobalTenantOnlinePaymentEnabled());
    loadGeniusPayAgencyConfig();

    // Load Last Backup Date
    // Load Active Tab
    const savedTab = localStorage.getItem("gestimmo_settings_active_tab");
    if (savedTab && ["infos", "facturation", "portails", "users", "archivage"].includes(savedTab)) {
      setActiveTab(savedTab);
    }

    // Load Last Backup Date
    const savedBackupDate = localStorage.getItem("gestimmo_last_backup_date");
    if (savedBackupDate) {
      setLastBackupDate(savedBackupDate);
    }

    // Load Users (STRICTEMENT isolés par agence — ne jamais charger les utilisateurs d'une autre agence)
    const activeCompanyId = getActiveCompanyId();
    const isMainAgency = activeCompanyId === DEFAULT_COMPANY_ID;
    const localAgencyUsers = getCompanyUsersForAgency(activeCompanyId);

    const buildSessionAdminFallback = (): UserAccount[] => {
      const adminSession = getPortalSession("ADMIN");
      const sessionCompanyId = adminSession?.companyId || adminSession?.company_id || "";
      if (adminSession && (!sessionCompanyId || sessionCompanyId === activeCompanyId)) {
        const adminRole = mapDbRoleToUiRole(adminSession.role || "Administrateur");
        const adminEntry: UserAccount = {
          id: adminSession.id || `USR-${Date.now().toString().slice(-4)}`,
          companyId: activeCompanyId,
          companyName: adminSession.companyName,
          name: adminSession.name || "Administrateur",
          email: adminSession.email || adminSession.login || "",
          phone: adminSession.phone || "",
          login: adminSession.login || adminSession.email || "",
          password: adminSession.password || "••••••••",
          role: adminRole,
          status: "Actif",
          dateAdded:
            adminSession.dateAdded ||
            new Date().toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }),
          permissions: adminSession.permissions || getDefaultPermissions(adminRole),
        };
        return saveCompanyUsersForAgency(activeCompanyId, [adminEntry]);
      }
      return [];
    };

    const initialAgencyUsers =
      localAgencyUsers.length > 0 ? localAgencyUsers : buildSessionAdminFallback();
    setUsersList(initialAgencyUsers);

    // Synchroniser avec Supabase (table profiles filtrée STRICTEMENT par activeCompanyId)
    if (isSupabaseConfigured()) {
      fetchProfiles()
        .then((allRemoteProfiles) => {
          const agencyRemoteProfiles = (allRemoteProfiles || []).filter((p) => {
            if (isMainAgency) {
              return !p.company_id || p.company_id === DEFAULT_COMPANY_ID;
            }
            return p.company_id === activeCompanyId;
          });

          if (agencyRemoteProfiles.length === 0) return;

          const currentLocal = getCompanyUsersForAgency(activeCompanyId);
          const mergedMap = new Map<string, UserAccount>();

          agencyRemoteProfiles.forEach((p) => {
            const emailLower = (p.email || "").trim().toLowerCase();
            const localMatch = currentLocal.find(
              (u) =>
                u.id === p.id ||
                (emailLower && (u.email || "").trim().toLowerCase() === emailLower)
            );
            const uiRole = mapDbRoleToUiRole(p.role);
            const remotePerms: any = p.permissions || {};
            const resolvedPerms: UserPermissionRights =
              remotePerms.biens && remotePerms.parametres
                ? {
                    biens: remotePerms.biens,
                    locataires: remotePerms.locataires,
                    baux: remotePerms.baux,
                    paiements: remotePerms.paiements,
                    incidents: remotePerms.incidents,
                    parametres: remotePerms.parametres,
                  }
                : localMatch?.permissions || getDefaultPermissions(uiRole);

            const key = emailLower || p.id;
            mergedMap.set(key, {
              id: p.id,
              companyId: p.company_id || activeCompanyId,
              companyName: localMatch?.companyName,
              name: p.full_name || localMatch?.name || "Utilisateur",
              email: p.email || localMatch?.email || "",
              phone: p.phone || localMatch?.phone || "",
              login:
                (typeof remotePerms.login === "string" && remotePerms.login.trim()) ||
                localMatch?.login ||
                (p.phone ? p.phone.replace(/\s+/g, "").trim() : "") ||
                p.email ||
                "",
              password:
                (typeof remotePerms.password === "string" && remotePerms.password.trim()) ||
                localMatch?.password ||
                "••••••••",
              role: uiRole,
              status:
                remotePerms.status === "Inactif"
                  ? "Inactif"
                  : remotePerms.status === "En attente"
                  ? "En attente"
                  : localMatch?.status || "Actif",
              dateAdded: p.created_at
                ? new Date(p.created_at).toLocaleDateString("fr-FR", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })
                : localMatch?.dateAdded || "01 Janv 2026",
              permissions: resolvedPerms,
            });
          });

          // Conserver aussi les utilisateurs créés localement pour CETTE agence (uniquement) pas encore dans Supabase
          currentLocal.forEach((u) => {
            if (u.companyId && u.companyId !== activeCompanyId) return;
            const key = (u.email || "").trim().toLowerCase() || u.id;
            if (!mergedMap.has(key)) {
              mergedMap.set(key, { ...u, companyId: activeCompanyId });
            }
          });

          const finalAgencyUsers = saveCompanyUsersForAgency(
            activeCompanyId,
            Array.from(mergedMap.values())
          );
          setUsersList(finalAgencyUsers);
        })
        .catch((err) => {
          console.warn("Erreur chargement utilisateurs agence depuis Supabase:", err);
        });
    }

    // Load Company Info & Logo first so bank defaults have accurate agency name & phone
    const initialCompany = getStoredCompanyInfo();
    setCompanyInfo(initialCompany);

    const adminSession = getPortalSession("ADMIN");
    const defaultAgencyName =
      (initialCompany.name && (isMainAgency || initialCompany.name !== defaultCompanyInfo.name)
        ? initialCompany.name
        : "") ||
      adminSession?.companyName ||
      "";
    const defaultAgencyPhone =
      (initialCompany.phone && (isMainAgency || initialCompany.phone !== defaultCompanyInfo.phone)
        ? initialCompany.phone
        : "") ||
      adminSession?.phone ||
      "";

    const buildDefaultBankInfo = (agencyName: string, agencyPhone: string) => ({
      bankName: "",
      iban: "",
      bic: "",
      accountOwner: agencyName,
      waveMerchant: agencyPhone,
      orangeMoney: agencyPhone,
      note: "Mentions légales figurant sur les reçus de paiement et avis d'échéance.",
    });

    // Load Bank Info (STRICTEMENT isolé par agence via companyId)
    let hasAgencySavedBank = false;
    try {
      const scopedBankKey = `gestimmo_bank_info_${activeCompanyId}`;
      const scopedRaw = localStorage.getItem(scopedBankKey);
      const legacyRaw = localStorage.getItem("gestimmo_bank_info");
      let parsedBank: any = null;

      if (scopedRaw) {
        parsedBank = JSON.parse(scopedRaw);
      } else if (legacyRaw) {
        const candidate = JSON.parse(legacyRaw);
        // Accepter le stockage global uniquement s'il appartient explicitement à cette agence
        // ou s'il s'agit de l'agence principale historique sans companyId
        if (candidate?.companyId === activeCompanyId || (!candidate?.companyId && isMainAgency)) {
          parsedBank = candidate;
        }
      }

      if (parsedBank && typeof parsedBank === "object") {
        hasAgencySavedBank = true;
        setBankInfo({
          bankName: parsedBank.bankName ?? "",
          iban: parsedBank.iban ?? "",
          bic: parsedBank.bic ?? "",
          accountOwner: parsedBank.accountOwner || defaultAgencyName,
          waveMerchant: parsedBank.waveMerchant || defaultAgencyPhone,
          orangeMoney: parsedBank.orangeMoney || defaultAgencyPhone,
          note:
            parsedBank.note ||
            "Mentions légales figurant sur les reçus de paiement et avis d'échéance.",
        });
      } else {
        setBankInfo(buildDefaultBankInfo(defaultAgencyName, defaultAgencyPhone));
      }
    } catch {
      setBankInfo(buildDefaultBankInfo(defaultAgencyName, defaultAgencyPhone));
    }

    if (isSupabaseConfigured()) {
      fetchCompanyFromSupabase().then((remote) => {
        if (remote) {
          setCompanyInfo((prev) => ({
            ...prev,
            ...remote,
            rccm: prev.rccm || remote.rccm || defaultCompanyInfo.rccm,
          }));
          if (!hasAgencySavedBank) {
            setBankInfo((prev) => ({
              ...prev,
              accountOwner: prev.accountOwner || remote.name || "",
              waveMerchant: prev.waveMerchant || remote.phone || "",
              orangeMoney: prev.orangeMoney || remote.phone || "",
            }));
          }
        }
      });
    }

    const handleCompanyUpdate = (e: any) => {
      if (e.detail) {
        setCompanyInfo(e.detail);
      } else {
        setCompanyInfo(getStoredCompanyInfo());
      }
    };
    window.addEventListener("gestimmo_company_updated", handleCompanyUpdate);
    window.addEventListener("storage", handleCompanyUpdate);

    return () => {
      window.removeEventListener("gestimmo_company_updated", handleCompanyUpdate);
      window.removeEventListener("storage", handleCompanyUpdate);
    };
  }, []);

  const getStorageStats = () => {
    if (typeof window === "undefined") return { biens: 0, logements: 0, proprietaires: 0, locataires: 0, baux: 0, paiements: 0, reversements: 0, incidents: 0 };
    const parseLen = (key: string) => {
      try {
        const item = localStorage.getItem(key);
        if (!item) return 0;
        const parsed = JSON.parse(item);
        return Array.isArray(parsed) ? parsed.length : 1;
      } catch {
        return 0;
      }
    };
    return {
      biens: parseLen("gestimmo_biens"),
      logements: parseLen("gestimmo_logements"),
      proprietaires: parseLen("gestimmo_proprietaires"),
      locataires: parseLen("gestimmo_locataires"),
      baux: parseLen("gestimmo_baux"),
      paiements: parseLen("gestimmo_paiements"),
      reversements: parseLen("gestimmo_reversements"),
      incidents: parseLen("gestimmo_incidents"),
    };
  };

  const handleExportArchive = async () => {
    setIsExporting(true);
    try {
      const localStorageData: Record<string, any> = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("gestimmo_")) {
          const val = localStorage.getItem(key);
          if (val !== null) {
            try {
              localStorageData[key] = JSON.parse(val);
            } catch {
              localStorageData[key] = val;
            }
          }
        }
      }

      // Collect IndexedDB files
      const indexedDBFiles = await getAllStoredFiles();

      const now = new Date();
      const formattedDate = now.toLocaleDateString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });

      const backupPayload = {
        appName: "GESTIMMO",
        version: "1.0",
        exportDate: now.toISOString(),
        formattedDate: formattedDate,
        storage: localStorageData,
        files: indexedDBFiles,
      };

      const jsonString = JSON.stringify(backupPayload, null, 2);
      const blob = new Blob([jsonString], { type: "application/json" });
      const url = URL.createObjectURL(blob);

      const downloadLink = document.createElement("a");
      const dateSuffix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}h${String(now.getMinutes()).padStart(2, "0")}`;
      downloadLink.href = url;
      downloadLink.download = `GESTIMMO_Archive_${dateSuffix}.json`;
      document.body.appendChild(downloadLink);
      downloadLink.click();
      document.body.removeChild(downloadLink);
      URL.revokeObjectURL(url);

      localStorage.setItem("gestimmo_last_backup_date", formattedDate);
      setLastBackupDate(formattedDate);
      showToast("Archive des données générée et téléchargée avec succès !");
    } catch (err) {
      console.error(err);
      alert("Une erreur est survenue lors de la création de l'archive.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleSelectImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.endsWith(".json") && file.type !== "application/json") {
      alert("Veuillez sélectionner un fichier de sauvegarde JSON valide (.json).");
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const content = event.target?.result as string;
        const parsed = JSON.parse(content);

        if (!parsed || typeof parsed !== "object") {
          alert("Le fichier sélectionné ne contient pas une sauvegarde GESTIMMO valide.");
          return;
        }

        const storage = parsed.storage || parsed;
        const hasGestimmoKeys = Object.keys(storage).some((k) => k.startsWith("gestimmo_"));

        if (!hasGestimmoKeys && !parsed.appName) {
          alert("Le fichier sélectionné ne contient pas une sauvegarde GESTIMMO valide.");
          return;
        }

        setImportPreview(parsed);
        setIsRestoreModalOpen(true);
      } catch (err) {
        console.error(err);
        alert("Erreur de lecture du fichier. Assurez-vous qu'il s'agit d'un fichier JSON valide.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleConfirmRestore = async () => {
    if (!importPreview) return;

    setIsImporting(true);
    try {
      const storageObj = importPreview.storage || importPreview;

      // Clean existing gestimmo keys to avoid ghost data
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("gestimmo_")) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));

      // Restore localStorage entries
      Object.entries(storageObj).forEach(([key, val]) => {
        if (key.startsWith("gestimmo_")) {
          let stringVal: string;
          if (typeof val === "string") {
            stringVal = val;
          } else {
            stringVal = JSON.stringify(val);
          }
          localStorage.setItem(key, stringVal);
        }
      });

      // Restore IndexedDB files if present
      if (importPreview.files) {
        await restoreStoredFiles(importPreview.files);
      }

      // Sync restored data to Supabase database if configured
      await syncRestoredDataToSupabase(storageObj);

      setIsRestoreModalOpen(false);
      showToast("Données restaurées avec succès ! Rechargement de l'application...");

      setTimeout(() => {
        window.location.reload();
      }, 1200);
    } catch (err) {
      console.error(err);
      alert("Une erreur est survenue lors de la restauration des données.");
    } finally {
      setIsImporting(false);
    }
  };


  const handleSaveUsersList = (updated: UserAccount[]) => {
    const activeCompanyId = getActiveCompanyId();
    const saved = saveCompanyUsersForAgency(activeCompanyId, updated);
    setUsersList(saved);
  };

  const handleRoleChange = (newRole: UserAccount["role"]) => {
    setUserRole(newRole);
    setUserPermissions(getDefaultPermissions(newRole));
  };

  const togglePermission = (moduleKey: keyof UserPermissionRights, permType: "view" | "edit" | "delete" | "viewCredentials") => {
    setUserPermissions((prev) => {
      const currentVal = prev[moduleKey]?.[permType];
      const newVal = permType === "viewCredentials" ? currentVal === false : !currentVal;
      return {
        ...prev,
        [moduleKey]: {
          ...prev[moduleKey],
          [permType]: newVal,
        },
      };
    });
  };

  const handleCreateOrUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userName.trim() || !userEmail.trim()) {
      alert("Veuillez renseigner le nom et l'adresse email.");
      return;
    }

    const activeCompanyId = getActiveCompanyId();
    const cleanName = userName.trim();
    const cleanEmail = userEmail.trim().toLowerCase();
    const cleanPhone = userPhone.trim();

    if (editingUser) {
      const cleanPhoneLogin = cleanPhone.replace(/\s+/g, "");
      const updatedUser: UserAccount = {
        ...editingUser,
        companyId: activeCompanyId,
        name: cleanName,
        email: cleanEmail,
        login: editingUser.login || cleanPhoneLogin || cleanEmail,
        phone: cleanPhone,
        role: userRole,
        status: userStatus,
        permissions: userPermissions,
      };

      if (isSupabaseConfigured() && isUuidString(editingUser.id)) {
        // Préserver assignedLogements & gerantPermissions s'ils existent dans gestimmo_equipe
        let preservedAssigned: string[] = [];
        try {
          const rawEq = localStorage.getItem("gestimmo_equipe");
          const eqList = rawEq ? JSON.parse(rawEq) : [];
          const eqMatch = Array.isArray(eqList) ? eqList.find((m: any) => m.id === editingUser.id) : null;
          if (Array.isArray(eqMatch?.assignedLogements)) preservedAssigned = eqMatch.assignedLogements;
        } catch {}

        const ok = await updateProfile(editingUser.id, {
          full_name: cleanName,
          email: cleanEmail,
          phone: cleanPhone || null,
          role: mapUiRoleToDbRole(userRole),
          permissions: {
            ...userPermissions,
            assignedLogements: preservedAssigned,
            login: updatedUser.login,
            ...(updatedUser.password && !updatedUser.password.includes("••••")
              ? { password: updatedUser.password }
              : {}),
            status: userStatus,
          },
        });
        if (!ok) {
          alert("Erreur : la modification de l'utilisateur n'a pas pu être enregistrée côté serveur.");
          return;
        }
      }

      const updatedList = usersList.map((u) => (u.id === editingUser.id ? updatedUser : u));
      handleSaveUsersList(updatedList);

      // Synchroniser aussi gestimmo_equipe
      try {
        const rawEq = localStorage.getItem("gestimmo_equipe");
        if (rawEq) {
          const eqList = JSON.parse(rawEq);
          if (Array.isArray(eqList)) {
            const nextEq = eqList.map((m: any) =>
              m.id === editingUser.id
                ? {
                    ...m,
                    name: cleanName,
                    email: cleanEmail,
                    phone: cleanPhone,
                    role: userRole === "Administrateur" ? "Super Admin" : userRole === "Gestionnaire" ? "Gérant" : userRole,
                    status: userStatus,
                  }
                : m
            );
            localStorage.setItem("gestimmo_equipe", JSON.stringify(nextEq));
          }
        }
      } catch {}

      invalidateDatabaseCache();
      showToast(`Utilisateur "${cleanName}" mis à jour avec succès.`);
      setIsAddUserModalOpen(false);
      setEditingUser(null);
    } else {
      // Automatic password generation (le numéro de téléphone est utilisé en priorité comme login)
      const prefix = userRole === "Administrateur" ? "Admin" : userRole === "Comptable" ? "Compta" : "Gest";
      const randomDigits = Math.floor(1000 + Math.random() * 9000);
      const generatedPassword = `${prefix}${randomDigits}!`;
      const cleanPhoneLogin = cleanPhone.replace(/\s+/g, "");
      const generatedLogin = cleanPhoneLogin || cleanEmail;

      let createdId =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `USR-${Date.now().toString().slice(-4)}`;

      if (isSupabaseConfigured()) {
        const dbCreated = await createProfile({
          id: isUuidString(createdId) ? createdId : undefined,
          company_id: activeCompanyId,
          full_name: cleanName,
          email: cleanEmail,
          phone: cleanPhone || null,
          role: mapUiRoleToDbRole(userRole),
          permissions: {
            ...userPermissions,
            login: generatedLogin,
            password: generatedPassword,
            status: userStatus,
          },
        });
        if (dbCreated?.id) {
          createdId = dbCreated.id;
        }
      }

      const newUser: UserAccount = {
        id: createdId,
        companyId: activeCompanyId,
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        login: generatedLogin,
        password: generatedPassword,
        role: userRole,
        status: userStatus,
        dateAdded: new Date().toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" }),
        permissions: userPermissions,
      };

      const updatedList = [...usersList, newUser];
      handleSaveUsersList(updatedList);
      setIsAddUserModalOpen(false);

      // Open Success Credentials Modal
      setViewedCredentials({
        user: newUser,
        isNew: true,
      });
    }

    // Reset Form
    setUserName("");
    setUserEmail("");
    setUserPhone("");
    setUserRole("Gestionnaire");
    setUserStatus("Actif");
    setUserPermissions(getDefaultPermissions("Gestionnaire"));
  };

  const handleOpenEditModal = (user: UserAccount) => {
    setEditingUser(user);
    setUserName(user.name);
    setUserEmail(user.email);
    setUserPhone(user.phone);
    setUserRole(user.role);
    setUserStatus(user.status || "Actif");
    setUserPermissions(user.permissions || getDefaultPermissions(user.role));
    setIsAddUserModalOpen(true);
  };

  const handleDeleteUser = async (id: string) => {
    if (isSupabaseConfigured() && isUuidString(id)) {
      const ok = await deleteProfile(id);
      if (!ok) {
        alert("La suppression de l'utilisateur a échoué côté serveur. Veuillez réessayer.");
        return;
      }
    }
    const updated = usersList.filter((u) => u.id !== id);
    handleSaveUsersList(updated);

    // Retirer aussi de gestimmo_equipe
    try {
      const rawEq = localStorage.getItem("gestimmo_equipe");
      if (rawEq) {
        const eqList = JSON.parse(rawEq);
        if (Array.isArray(eqList)) {
          localStorage.setItem("gestimmo_equipe", JSON.stringify(eqList.filter((m: any) => m.id !== id)));
        }
      }
    } catch {}

    invalidateDatabaseCache();
    setUserToDelete(null);
    showToast("Utilisateur supprimé de la gestion d'entreprise.");
  };

  const handleToggleUserStatus = async (user: UserAccount) => {
    const nextStatus = user.status === "Actif" ? "Inactif" : "Actif";
    if (isSupabaseConfigured() && isUuidString(user.id)) {
      const ok = await updateProfile(user.id, {
        permissions: {
          ...(user.permissions || getDefaultPermissions(user.role)),
          login: user.login || user.phone || user.email,
          ...(user.password && !user.password.includes("••••") ? { password: user.password } : {}),
          status: nextStatus,
        },
      });
      if (!ok) {
        alert("Impossible de modifier le statut de l'utilisateur côté serveur.");
        return;
      }
    }
    const updated = usersList.map((u) => (u.id === user.id ? { ...u, status: nextStatus as any } : u));
    handleSaveUsersList(updated);

    try {
      const rawEq = localStorage.getItem("gestimmo_equipe");
      if (rawEq) {
        const eqList = JSON.parse(rawEq);
        if (Array.isArray(eqList)) {
          localStorage.setItem(
            "gestimmo_equipe",
            JSON.stringify(eqList.map((m: any) => (m.id === user.id ? { ...m, status: nextStatus } : m)))
          );
        }
      }
    } catch {}

    invalidateDatabaseCache();
    showToast(`Statut de ${user.name} passé à "${nextStatus}".`);
  };

  const handleSaveBankInfo = async () => {
    setIsSavingSettings(true);
    try {
      const activeCompanyId = getActiveCompanyId();
      const payload = {
        ...bankInfo,
        companyId: activeCompanyId,
      };
      localStorage.setItem(`gestimmo_bank_info_${activeCompanyId}`, JSON.stringify(payload));
      localStorage.setItem("gestimmo_bank_info", JSON.stringify(payload));
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("storage"));
      }
      setIsSavedBank(true);
      setTimeout(() => setIsSavedBank(false), 3000);
      showToast("Coordonnées bancaires & RIB sauvegardés avec succès !");
    } catch (e) {
      console.error(e);
      showToast("Erreur lors de l'enregistrement du RIB.");
    } finally {
      setTimeout(() => setIsSavingSettings(false), 200);
    }
  };

  const handleSaveSettings = async () => {
    setIsSavingSettings(true);
    try {
      if (activeTab === "infos") {
        await handleSaveCompanyInfo();
      } else if (activeTab === "facturation") {
        await handleSaveBankInfo();
      } else if (activeTab === "users") {
        handleSaveUsersList(usersList);
        showToast("Liste des utilisateurs mise à jour avec succès !");
      } else {
        await handleSaveCompanyInfo();
        await handleSaveBankInfo();
        showToast("Modifications enregistrées avec succès !");
      }
    } catch (err) {
      console.error(err);
      showToast("Une erreur est survenue lors de l'enregistrement.");
    } finally {
      setTimeout(() => setIsSavingSettings(false), 300);
    }
  };



  const getRoleBadgeVariant = (role: UserAccount["role"]) => {
    switch (role) {
      case "Administrateur":
        return "danger";
      case "Gestionnaire":
        return "info";
      case "Comptable":
        return "success";
      case "Agent de terrain":
        return "warning";
      default:
        return "default";
    }
  };

  const moduleLabels: Record<keyof UserPermissionRights, { title: string; desc: string }> = {
    biens: { title: "Biens & Logements", desc: "Consultation, création et modification des biens" },
    locataires: { title: "Locataires & Propriétaires", desc: "Fiches contacts et informations personnelles" },
    baux: { title: "Baux & Contrats", desc: "Établissement, signature et annulation des baux" },
    paiements: { title: "Paiements & Reçus", desc: "Encaissement des loyers, quittances et comptabilité" },
    incidents: { title: "Incidents & Constats", desc: "États des lieux et suivi des demandes de réparation" },
    parametres: { title: "Paramètres Entreprise", desc: "Modification des modèles et options générales" },
  };

  if (!can("parametres", "view")) {
    return <AccessDeniedCard moduleName="Paramètres & Gestion des utilisateurs" />;
  }

  return (
    <div className="space-y-6 pt-12 md:pt-0 pb-12 max-w-5xl mx-auto relative">
      {/* Toast Notification */}
      {successToast && (
        <div className="fixed bottom-6 right-6 z-50 bg-gray-900 text-white px-5 py-3 rounded-xl shadow-2xl flex items-center gap-3 border border-gray-700 animate-in fade-in slide-in-from-bottom-4 duration-300">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span className="text-sm font-medium">{successToast}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Paramètres de l'entreprise</h1>
          <p className="text-sm text-gray-500 mt-1">Configurez votre compte, vos préférences, utilisateurs et modèles.</p>
        </div>
        <button 
          type="button"
          onClick={handleSaveSettings}
          disabled={isSavingSettings}
          className={cn(
            "px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center shadow-sm w-fit cursor-pointer disabled:opacity-75",
            isSavedCompany || isSavedBank
              ? "bg-emerald-600 text-white hover:bg-emerald-700"
              : "bg-primary text-white hover:bg-primary/90"
          )}
        >
          {isSavingSettings ? (
            <>
              <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> Enregistrement...
            </>
          ) : (isSavedCompany || isSavedBank) ? (
            <>
              <Check className="h-4 w-4 mr-2" /> Modifications enregistrées !
            </>
          ) : (
            <>
              <Save className="h-4 w-4 mr-2" /> Enregistrer les modifications
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        {/* Sidebar Nav */}
        <div className="space-y-1">
          <button 
            type="button"
            onClick={() => handleTabChange("infos")}
            className={`w-full flex items-center gap-3 px-4 py-2.5 font-medium rounded-lg text-sm transition-colors text-left ${activeTab === 'infos' ? 'bg-primary-50 text-primary font-semibold' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'}`}>
            <Building className="w-4 h-4" /> Infos Entreprise
          </button>
          <button 
            type="button"
            onClick={() => handleTabChange("facturation")}
            className={`w-full flex items-center gap-3 px-4 py-2.5 font-medium rounded-lg text-sm transition-colors text-left ${activeTab === 'facturation' ? 'bg-primary-50 text-primary font-semibold' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'}`}>
            <CreditCard className="w-4 h-4" /> Facturation & RIB
          </button>
          <button 
            type="button"
            onClick={() => handleTabChange("portails")}
            className={`w-full flex items-center gap-3 px-4 py-2.5 font-medium rounded-lg text-sm transition-colors text-left ${activeTab === 'portails' ? 'bg-primary-50 text-primary font-semibold' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'}`}>
            <Sliders className="w-4 h-4" /> Portails &amp; Accès
          </button>

          <button 
            type="button"
            onClick={() => handleTabChange("users")}
            className={`w-full flex items-center gap-3 px-4 py-2.5 font-medium rounded-lg text-sm transition-colors text-left ${activeTab === 'users' ? 'bg-primary-50 text-primary font-semibold' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'}`}>
            <Users className="w-4 h-4" /> Utilisateurs ({usersList.length})
          </button>
          <button 
            type="button"
            onClick={() => handleTabChange("archivage")}
            className={`w-full flex items-center gap-3 px-4 py-2.5 font-medium rounded-lg text-sm transition-colors text-left ${activeTab === 'archivage' ? 'bg-primary-50 text-primary font-semibold' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'}`}>
            <Database className="w-4 h-4" /> Archivage & Restauration
          </button>
        </div>

        {/* Content Area */}
        <div className="md:col-span-3 space-y-6">
          {/* TAB 1: INFOS ENTREPRISE */}
          {activeTab === "infos" && (
            <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm space-y-6">
              <div className="flex justify-between items-center">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">Informations Générales</h2>
                  <p className="text-sm text-gray-500 mt-1">Identité légale et coordonnées officielles de votre agence immobilière.</p>
                </div>
              </div>
              
              <div className="flex items-center gap-6 pb-6 border-b border-app-border">
                <input
                  type="file"
                  ref={logoInputRef}
                  onChange={handleLogoUpload}
                  accept="image/png, image/jpeg, image/webp"
                  className="hidden"
                />
                <div 
                  onClick={() => logoInputRef.current?.click()}
                  className="w-24 h-24 rounded-xl bg-gray-50 border-2 border-dashed border-gray-300 flex items-center justify-center cursor-pointer hover:bg-gray-100 transition-colors overflow-hidden group relative"
                  title="Cliquer pour téléverser votre logo"
                >
                  {companyInfo.logo ? (
                    <img src={companyInfo.logo} alt="Logo" className="w-full h-full object-contain p-2" />
                  ) : (
                    <span className="text-xs text-gray-500 font-medium text-center px-2 group-hover:text-primary transition-colors">
                      Ajouter Logo
                    </span>
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 mb-1">Logo de l'entreprise</h3>
                  <p className="text-xs text-gray-500 mb-3">Format recommandé : PNG ou JPG (max 2MB). Affiché sur vos contrats et quittances.</p>
                  <div className="flex items-center gap-2">
                    <button 
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="px-3 py-1.5 border border-app-border text-gray-700 text-xs font-medium rounded-lg hover:bg-gray-50 transition-colors cursor-pointer"
                    >
                      Parcourir...
                    </button>
                    {companyInfo.logo && (
                      <button 
                        type="button"
                        onClick={() => {
                          setCompanyInfo(prev => ({ ...prev, logo: "" }));
                          localStorage.removeItem("gestimmo_company_logo");
                          showToast("Logo supprimé.");
                        }}
                        className="px-3 py-1.5 border border-red-200 text-red-600 text-xs font-medium rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        Supprimer
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Nom de l'entreprise</label>
                  <input 
                    type="text" 
                    value={companyInfo.name || ""} 
                    onChange={(e) => setCompanyInfo({ ...companyInfo, name: e.target.value })}
                    className="w-full px-3 py-2 border border-app-border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 text-gray-900 font-medium" 
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Numéro RCCM / SIRET</label>
                  <input 
                    type="text" 
                    value={companyInfo.rccm || ""} 
                    onChange={(e) => setCompanyInfo({ ...companyInfo, rccm: e.target.value })}
                    className="w-full px-3 py-2 border border-app-border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 text-gray-900 font-mono" 
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Adresse du siège social</label>
                  <input 
                    type="text" 
                    value={companyInfo.address || ""} 
                    onChange={(e) => setCompanyInfo({ ...companyInfo, address: e.target.value })}
                    className="w-full px-3 py-2 border border-app-border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 text-gray-900" 
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Téléphone contact</label>
                  <input 
                    type="tel" 
                    value={companyInfo.phone || ""} 
                    onChange={(e) => setCompanyInfo({ ...companyInfo, phone: e.target.value })}
                    className="w-full px-3 py-2 border border-app-border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 text-gray-900 font-medium" 
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Email de contact</label>
                  <input 
                    type="email" 
                    value={companyInfo.email || ""} 
                    onChange={(e) => setCompanyInfo({ ...companyInfo, email: e.target.value })}
                    className="w-full px-3 py-2 border border-app-border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 text-gray-900 font-medium" 
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-app-border flex justify-end">
                <button
                  type="button"
                  onClick={handleSaveCompanyInfo}
                  disabled={isSavingSettings}
                  className={cn(
                    "px-5 py-2.5 rounded-xl text-sm font-semibold transition-all flex items-center shadow-sm cursor-pointer disabled:opacity-75",
                    isSavedCompany
                      ? "bg-emerald-600 text-white hover:bg-emerald-700 shadow-md"
                      : "bg-primary text-white hover:bg-primary/90"
                  )}
                >
                  {isSavingSettings ? (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> Enregistrement...
                    </>
                  ) : isSavedCompany ? (
                    <>
                      <Check className="w-4 h-4 mr-2" /> Informations enregistrées !
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4 mr-2" /> Enregistrer les informations
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: FACTURATION & RIB */}
          {activeTab === "facturation" && (
            <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm space-y-6">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Coordonnées Bancaires & RIB</h2>
                <p className="text-sm text-gray-500 mt-1">Ces informations bancaires et marchandes sont affichées sur les appels de loyers et reçus de paiement.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Nom de la Banque</label>
                  <input 
                    type="text" 
                    value={bankInfo.bankName}
                    onChange={(e) => setBankInfo({ ...bankInfo, bankName: e.target.value })}
                    className="w-full px-3 py-2 border border-app-border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 text-gray-900 font-medium" 
                    placeholder="Ex: NSIA Banque"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Titulaire du Compte</label>
                  <input 
                    type="text" 
                    value={bankInfo.accountOwner}
                    onChange={(e) => setBankInfo({ ...bankInfo, accountOwner: e.target.value })}
                    className="w-full px-3 py-2 border border-app-border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 text-gray-900 font-medium" 
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">IBAN / Numéro de Compte RIB</label>
                  <input 
                    type="text" 
                    value={bankInfo.iban}
                    onChange={(e) => setBankInfo({ ...bankInfo, iban: e.target.value })}
                    className="w-full px-3 py-2 border border-app-border rounded-lg text-sm font-mono outline-none focus:ring-2 focus:ring-primary/20 text-gray-900 font-semibold" 
                    placeholder="Ex: CI93 CI01 2011 0123 4567 8901 2345"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Code BIC / SWIFT</label>
                  <input 
                    type="text" 
                    value={bankInfo.bic}
                    onChange={(e) => setBankInfo({ ...bankInfo, bic: e.target.value })}
                    className="w-full px-3 py-2 border border-app-border rounded-lg text-sm font-mono outline-none focus:ring-2 focus:ring-primary/20 text-gray-900" 
                    placeholder="Ex: NSIA CIBJ"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Paiement Mobile Wave Merchant</label>
                  <input 
                    type="text" 
                    value={bankInfo.waveMerchant}
                    onChange={(e) => setBankInfo({ ...bankInfo, waveMerchant: e.target.value })}
                    className="w-full px-3 py-2 border border-app-border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 text-gray-900" 
                    placeholder="Numéro Wave de l'agence"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1.5">Paiement Orange Money Merchant</label>
                  <input 
                    type="text" 
                    value={bankInfo.orangeMoney}
                    onChange={(e) => setBankInfo({ ...bankInfo, orangeMoney: e.target.value })}
                    className="w-full px-3 py-2 border border-app-border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 text-gray-900" 
                    placeholder="Numéro Orange Money de l'agence"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button 
                  type="button"
                  onClick={handleSaveBankInfo}
                  disabled={isSavingSettings}
                  className={cn(
                    "px-4 py-2 rounded-lg text-sm font-medium transition-all shadow-sm flex items-center disabled:opacity-75 cursor-pointer",
                    isSavedBank
                      ? "bg-emerald-600 text-white hover:bg-emerald-700"
                      : "bg-primary text-white hover:bg-primary/90"
                  )}
                >
                  {isSavingSettings ? (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> Enregistrement...
                    </>
                  ) : isSavedBank ? (
                    <>
                      <Check className="w-4 h-4 mr-2" /> RIB enregistré !
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4 mr-2" /> Enregistrer le RIB
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
 
          {/* TAB 3: PORTAILS & ACCÈS */}
          {activeTab === "portails" && (
            <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm space-y-6">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Options des Portails Externes</h2>
                <p className="text-sm text-gray-500 mt-1">Configurez les fonctionnalités et options visibles par vos propriétaires et locataires sur leurs espaces respectifs.</p>
              </div>

              {/* Section Portail Propriétaire */}
              <div className="border border-app-border rounded-xl p-5 space-y-4 bg-gray-50/50">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-blue-100 text-blue-700 rounded-xl">
                    <Building className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-gray-900">Espace Propriétaire (/proprietaire)</h3>
                    <p className="text-xs text-gray-500">Droits et modules accessibles aux bailleurs lors de leur connexion</p>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-xl border border-app-border flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-gray-900">Bouton &amp; Onglet « Loyers en attente »</span>
                      {showPendingRentsGlobal ? (
                        <Badge variant="success" dot className="text-xs">Visible</Badge>
                      ) : (
                        <Badge variant="default" dot className="text-xs">Masqué</Badge>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 max-w-xl leading-relaxed">
                      Permet aux propriétaires de voir sur leur menu latéral et leur espace les loyers déjà réglés par leurs locataires mais dont le virement de reversement financier (CRG) n'a pas encore été exécuté par votre agence.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleTogglePendingRentsVisibility}
                    className={cn(
                      "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2",
                      showPendingRentsGlobal ? "bg-primary" : "bg-gray-200"
                    )}
                  >
                    <span
                      className={cn(
                        "pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out",
                        showPendingRentsGlobal ? "translate-x-5" : "translate-x-0"
                      )}
                    />
                  </button>
                </div>

                <div className="text-xs text-gray-600 bg-blue-50/70 p-3.5 rounded-xl border border-blue-100 flex items-start gap-2.5">
                  <span className="font-semibold text-primary">💡 Note administrateur :</span>
                  <span>
                    Ce réglage s'applique par défaut à tous les propriétaires. Vous pouvez également personnaliser cette visibilité individuellement pour un propriétaire spécifique depuis sa fiche dans le menu « Propriétaires ».
                  </span>
                </div>
              </div>

              {/* Section Portail Locataire */}
              <div className="border border-app-border rounded-xl p-5 space-y-4 bg-gray-50/50">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-emerald-100 text-emerald-700 rounded-xl">
                    <CreditCard className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-gray-900">Espace Locataire (/locataire)</h3>
                    <p className="text-xs text-gray-500">Activation des fonctionnalités de règlement accessibles aux locataires</p>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-xl border border-app-border flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-gray-900">Paiement de loyer en ligne (Wave / Orange / MTN / Moov)</span>
                      {tenantOnlinePaymentGlobal ? (
                        <Badge variant="success" dot className="text-xs">Activé</Badge>
                      ) : (
                        <Badge variant="default" dot className="text-xs">Désactivé</Badge>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 max-w-xl leading-relaxed">
                      Autorise les locataires à régler leurs loyers et régulariser leurs impayés directement en ligne depuis leur tableau de bord. Si désactivé, les boutons de paiement en ligne sont masqués et le locataire est invité à régler auprès de l&apos;agence.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleToggleTenantOnlinePayment}
                    aria-label="Activer ou désactiver le paiement en ligne des locataires"
                    className={cn(
                      "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2",
                      tenantOnlinePaymentGlobal ? "bg-primary" : "bg-gray-200"
                    )}
                  >
                    <span
                      className={cn(
                        "pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out",
                        tenantOnlinePaymentGlobal ? "translate-x-5" : "translate-x-0"
                      )}
                    />
                  </button>
                </div>

                <div className="text-xs text-gray-600 bg-blue-50/70 p-3.5 rounded-xl border border-blue-100 flex items-start gap-2.5">
                  <span className="font-semibold text-primary">💡 Note administrateur :</span>
                  <span>
                    Ce réglage s&apos;applique par défaut à tous les locataires. Vous pouvez également activer ou désactiver le paiement en ligne individuellement pour un locataire précis depuis sa fiche dans le menu « Locataires ».
                  </span>
                </div>

                {/* Configuration Passerelle GeniusPay (par agence) */}
                <div className="bg-white p-5 rounded-xl border border-app-border space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-app-border pb-3.5">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 rounded-lg bg-primary/10 text-primary">
                        <Key className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-gray-900">
                            Passerelle GeniusPay (Clés API de votre agence)
                          </h4>
                          {gpLoading ? (
                            <Badge variant="default">Chargement...</Badge>
                          ) : gpStatusInfo.configured ? (
                            <Badge
                              variant={gpEnvironment === "production" ? "success" : "info"}
                              dot
                              className="text-xs"
                            >
                              {gpEnvironment === "production"
                                ? "Configuré • Production"
                                : "Configuré • Sandbox (Test)"}
                            </Badge>
                          ) : (
                            <Badge variant="warning" dot className="text-xs">
                              Non configuré
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-gray-500 mt-0.5">
                          Connectez votre compte marchand <strong>geniuspay.ci</strong> pour encaisser directement les loyers de vos locataires (Wave, Orange Money, MTN, Moov).
                        </p>
                      </div>
                    </div>

                    <div className="inline-flex rounded-lg border border-app-border p-1 bg-gray-50 self-start">
                      <button
                        type="button"
                        onClick={() => setGpEnvironment("sandbox")}
                        className={cn(
                          "px-3 py-1 rounded-md text-xs font-semibold transition-colors",
                          gpEnvironment === "sandbox"
                            ? "bg-white text-primary shadow-xs"
                            : "text-gray-600 hover:text-gray-900"
                        )}
                      >
                        Sandbox (Test)
                      </button>
                      <button
                        type="button"
                        onClick={() => setGpEnvironment("production")}
                        className={cn(
                          "px-3 py-1 rounded-md text-xs font-semibold transition-colors",
                          gpEnvironment === "production"
                            ? "bg-emerald-600 text-white shadow-xs"
                            : "text-gray-600 hover:text-gray-900"
                        )}
                      >
                        Production (Live)
                      </button>
                    </div>
                  </div>

                  {gpWarning && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>{gpWarning}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">
                        Clé publique (API Key) *
                      </label>
                      <input
                        type="text"
                        name="gp_merchant_api_key_nofill"
                        autoComplete="off"
                        data-lpignore="true"
                        data-1p-ignore="true"
                        data-bwignore="true"
                        data-no-upper="true"
                        readOnly
                        onFocus={(e) => e.currentTarget.removeAttribute("readonly")}
                        onPointerDown={(e) => e.currentTarget.removeAttribute("readonly")}
                        value={gpApiKeyInput}
                        onChange={(e) => setGpApiKeyInput(e.target.value)}
                        placeholder={
                          gpStatusInfo.apiKeyMasked
                            ? `Actuelle : ${gpStatusInfo.apiKeyMasked} (laisser vide pour conserver)`
                            : gpEnvironment === "production"
                            ? "pk_live_... ou sk_live_..."
                            : "sk_sandbox_... ou pk_test_..."
                        }
                        className="w-full px-3 py-2 border border-app-border rounded-lg text-xs font-mono text-gray-900 bg-white outline-none focus:ring-2 focus:ring-primary/20 normal-case"
                      />
                      {gpStatusInfo.apiKeyMasked && (
                        <p className="text-[11px] text-emerald-700 mt-1 font-mono">
                          Enregistrée : {gpStatusInfo.apiKeyMasked}
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">
                        Clé secrète (API Secret) *
                      </label>
                      <div className="relative">
                        <input
                          type={gpShowSecrets ? "text" : "password"}
                          name="gp_merchant_api_secret_nofill"
                          autoComplete="new-password"
                          data-lpignore="true"
                          data-1p-ignore="true"
                          data-bwignore="true"
                          data-no-upper="true"
                          readOnly
                          onFocus={(e) => e.currentTarget.removeAttribute("readonly")}
                          onPointerDown={(e) => e.currentTarget.removeAttribute("readonly")}
                          value={gpApiSecretInput}
                          onChange={(e) => setGpApiSecretInput(e.target.value)}
                          placeholder={
                            gpStatusInfo.hasApiSecret
                              ? "•••••••••••• (enregistrée — laisser vide pour conserver)"
                              : "Collez votre API Secret GeniusPay"
                          }
                          className="w-full px-3 py-2 pr-9 border border-app-border rounded-lg text-xs font-mono text-gray-900 bg-white outline-none focus:ring-2 focus:ring-primary/20 normal-case"
                        />
                        <button
                          type="button"
                          onClick={() => setGpShowSecrets((s) => !s)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                          title={gpShowSecrets ? "Masquer" : "Afficher"}
                        >
                          {gpShowSecrets ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {gpStatusInfo.hasApiSecret && (
                        <p className="text-[11px] text-emerald-700 mt-1">
                          ✓ Clé secrète enregistrée côté serveur
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">
                        Secret Webhook (X-Webhook-Signature)
                      </label>
                      <input
                        type={gpShowSecrets ? "text" : "password"}
                        name="gp_merchant_webhook_secret_nofill"
                        autoComplete="new-password"
                        data-lpignore="true"
                        data-1p-ignore="true"
                        data-bwignore="true"
                        data-no-upper="true"
                        readOnly
                        onFocus={(e) => e.currentTarget.removeAttribute("readonly")}
                        onPointerDown={(e) => e.currentTarget.removeAttribute("readonly")}
                        value={gpWebhookSecretInput}
                        onChange={(e) => setGpWebhookSecretInput(e.target.value)}
                        placeholder={
                          gpStatusInfo.hasWebhookSecret
                            ? "•••••••••••• (enregistré — laisser vide pour conserver)"
                            : "whsec_... (depuis GeniusPay → Webhooks)"
                        }
                        className="w-full px-3 py-2 border border-app-border rounded-lg text-xs font-mono text-gray-900 bg-white outline-none focus:ring-2 focus:ring-primary/20 normal-case"
                      />
                      {gpStatusInfo.hasWebhookSecret && (
                        <p className="text-[11px] text-emerald-700 mt-1">
                          ✓ Secret Webhook enregistré côté serveur
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">
                        URL de base API GeniusPay
                      </label>
                      <div className="relative">
                        <Globe className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="url"
                          name="gp_base_url_nofill"
                          autoComplete="off"
                          data-no-upper="true"
                          value={gpBaseUrl}
                          onChange={(e) => setGpBaseUrl(e.target.value)}
                          placeholder="https://geniuspay.ci/api/v1"
                          className="w-full pl-8 pr-3 py-2 border border-app-border rounded-lg text-xs font-mono text-gray-900 bg-white outline-none focus:ring-2 focus:ring-primary/20 normal-case"
                        />
                      </div>
                    </div>
                  </div>

                  {/* URL Webhook à coller dans GeniusPay */}
                  {gpStatusInfo.webhookUrl && (
                    <div className="p-3.5 rounded-xl bg-gray-50 border border-app-border space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                          URL Webhook à copier dans GeniusPay → Intégrations → Webhooks
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyWebhookUrl}
                          className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                        >
                          {gpCopiedWebhook ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" /> Copié !
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" /> Copier l&apos;URL
                            </>
                          )}
                        </button>
                      </div>
                      <code className="block text-[11px] font-mono text-gray-800 bg-white border border-gray-200 rounded-lg px-3 py-2 break-all select-all">
                        {gpStatusInfo.webhookUrl}
                      </code>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <p className="text-[11px] text-gray-500 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      Vos clés secrètes restent strictement côté serveur et ne sont jamais exposées aux locataires.
                    </p>
                    <button
                      type="button"
                      onClick={() => handleSaveGeniusPayConfig()}
                      disabled={gpSaving}
                      className="bg-primary text-white px-4 py-2 rounded-lg text-xs font-semibold hover:bg-primary/90 transition-colors flex items-center justify-center gap-2 shadow-sm disabled:opacity-50 shrink-0"
                    >
                      {gpSaving ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Enregistrement...
                        </>
                      ) : (
                        <>
                          <Save className="w-3.5 h-3.5" />
                          Enregistrer la configuration GeniusPay
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}



          {/* TAB 4: UTILISATEURS (3) */}
          {activeTab === "users" && (
            <div className="space-y-6">
              {/* Top Banner / Add User Button */}
              <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">Utilisateurs & Gestionnaires de l'entreprise</h2>
                  <p className="text-sm text-gray-500 mt-0.5">Gérez les comptes d'accès et définissez les droits par module pour vos collaborateurs.</p>
                </div>
                <button
                  onClick={() => {
                    setEditingUser(null);
                    setUserName("");
                    setUserEmail("");
                    setUserPhone("");
                    setUserRole("Gestionnaire");
                    setUserStatus("Actif");
                    setUserPermissions(getDefaultPermissions("Gestionnaire"));
                    setIsAddUserModalOpen(true);
                  }}
                  className="bg-primary text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors flex items-center shadow-sm shrink-0"
                >
                  <UserPlus className="w-4 h-4 mr-2" /> Ajouter un utilisateur
                </button>
              </div>

              {/* Data Table */}
              <div className="bg-white rounded-2xl border border-app-border shadow-sm overflow-hidden flex flex-col">
                <div className="overflow-x-auto w-full">
                  <table className="w-full text-left border-collapse min-w-[700px]">
                    <thead>
                      <tr className="bg-primary-50/30 text-xs text-gray-500 uppercase tracking-wider border-b border-app-border">
                        <th className="px-6 py-4 font-medium">Utilisateur</th>
                        <th className="px-6 py-4 font-medium">Contact</th>
                        <th className="px-6 py-4 font-medium text-center">Rôle</th>
                        <th className="px-6 py-4 font-medium text-center">Statut</th>
                        <th className="px-6 py-4 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-app-border">
                      {usersList.length > 0 ? (
                        usersList.map((user) => (
                          <tr key={user.id} className="hover:bg-gray-50/50 transition-colors group">
                            {/* User Info */}
                            <td className="px-6 py-4 whitespace-nowrap">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center text-sm shrink-0 border border-primary/20">
                                  {user.name.split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2)}
                                </div>
                                <div>
                                  <p className="text-sm font-semibold text-gray-900">{user.name}</p>
                                  <p className="text-xs text-gray-400">Ajouté le {user.dateAdded}</p>
                                </div>
                              </div>
                            </td>

                            {/* Contact */}
                            <td className="px-6 py-4 whitespace-nowrap">
                              <div className="space-y-0.5">
                                <div className="flex items-center text-xs text-gray-600">
                                  <Mail className="w-3.5 h-3.5 mr-1.5 text-gray-400 shrink-0" />
                                  {user.email}
                                </div>
                                {user.phone && (
                                  <div className="flex items-center text-xs text-gray-500">
                                    <Phone className="w-3.5 h-3.5 mr-1.5 text-gray-400 shrink-0" />
                                    {user.phone}
                                  </div>
                                )}
                              </div>
                            </td>

                            {/* Role */}
                            <td className="px-6 py-4 whitespace-nowrap text-center">
                              <Badge variant={getRoleBadgeVariant(user.role)}>
                                {user.role}
                              </Badge>
                            </td>

                            {/* Status */}
                            <td className="px-6 py-4 whitespace-nowrap text-center">
                              <button
                                onClick={() => handleToggleUserStatus(user)}
                                title="Cliquer pour modifier le statut"
                                className="inline-flex cursor-pointer"
                              >
                                <Badge 
                                  dot 
                                  variant={user.status === "Actif" ? "success" : user.status === "En attente" ? "warning" : "default"}
                                >
                                  {user.status}
                                </Badge>
                              </button>
                            </td>

                            {/* Actions */}
                            <td className="px-6 py-4 whitespace-nowrap text-right">
                              <div className="flex items-center justify-end gap-2">
                                {can("parametres", "edit") && (
                                  <button
                                    onClick={() => handleToggleUserStatus(user)}
                                    className={`p-1.5 rounded-lg transition-colors border ${
                                      user.status === "Actif"
                                        ? "text-emerald-600 bg-emerald-50 hover:bg-red-50 hover:text-red-600 border-emerald-200 hover:border-red-200"
                                        : "text-red-500 bg-red-50 hover:bg-emerald-50 hover:text-emerald-600 border-red-200 hover:border-emerald-200"
                                    }`}
                                    title={user.status === "Actif" ? "Désactiver le compte de cet utilisateur" : "Activer le compte de cet utilisateur"}
                                  >
                                    <Power className="w-4 h-4" />
                                  </button>
                                )}
                                <button
                                  onClick={() => setViewedCredentials({ user, isNew: false })}
                                  className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors border border-transparent hover:border-amber-200"
                                  title="Consulter les identifiants d'accès"
                                >
                                  <Key className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => handleOpenEditModal(user)}
                                  className="p-1.5 text-gray-500 hover:text-primary hover:bg-primary-50 rounded-lg transition-colors border border-transparent hover:border-primary-100"
                                  title="Modifier l'utilisateur & ses droits"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => setUserToDelete(user)}
                                  className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors border border-transparent hover:border-red-200"
                                  title="Supprimer l'utilisateur"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={5} className="px-6 py-12 text-center text-gray-500">
                            Aucun utilisateur trouvé.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: ARCHIVAGE & DONNÉES */}
          {activeTab === "archivage" && (
            <div className="space-y-6">
              {/* Top Banner */}
              <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm">
                <div className="flex items-center gap-3 mb-2">
                  <div className="p-2.5 bg-primary/10 text-primary rounded-xl">
                    <Database className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-gray-900">Archivage et Restauration des Données</h2>
                    <p className="text-sm text-gray-500">Sauvegardez l'ensemble de vos données de gestion ou restaurez un fichier d'archive JSON.</p>
                  </div>
                </div>

                {/* Storage metrics summary */}
                <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-app-border">
                  <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-100">
                    <p className="text-xs text-gray-500 font-medium">Biens & Logements</p>
                    <p className="text-base font-bold text-gray-900 mt-0.5">
                      {getStorageStats().biens} bien(s) / {getStorageStats().logements} logt(s)
                    </p>
                  </div>
                  <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-100">
                    <p className="text-xs text-gray-500 font-medium">Locataires & Propriétaires</p>
                    <p className="text-base font-bold text-gray-900 mt-0.5">
                      {getStorageStats().locataires} loc. / {getStorageStats().proprietaires} prop.
                    </p>
                  </div>
                  <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-100">
                    <p className="text-xs text-gray-500 font-medium">Baux & Paiements</p>
                    <p className="text-base font-bold text-gray-900 mt-0.5">
                      {getStorageStats().baux} bail(aux) / {getStorageStats().paiements} paie.
                    </p>
                  </div>
                  <div className="bg-gray-50 p-3.5 rounded-xl border border-gray-100">
                    <p className="text-xs text-gray-500 font-medium">Statut Base de Données</p>
                    <p className="text-xs font-semibold text-emerald-600 mt-1 flex items-center">
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-500 shrink-0" /> Données actives
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Export Card */}
                <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm flex flex-col justify-between space-y-4 hover:border-gray-300 transition-colors">
                  <div className="space-y-3">
                    <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100">
                      <Archive className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-gray-900">Archiver / Exporter les Données</h3>
                      <p className="text-sm text-gray-500 mt-1">
                        Générez un fichier d'archive JSON complet contenant l'intégralité de la base de données : biens, baux, locataires, paiements, utilisateurs et modèles PDF.
                      </p>
                    </div>

                    {lastBackupDate ? (
                      <div className="inline-flex items-center text-xs text-gray-600 bg-gray-50 px-3 py-1.5 rounded-lg border border-gray-200">
                        <History className="w-3.5 h-3.5 text-gray-400 mr-1.5 shrink-0" />
                        Dernier archivage : <span className="font-semibold text-gray-900 ml-1">{lastBackupDate}</span>
                      </div>
                    ) : (
                      <p className="text-xs text-amber-600 font-medium">
                        • Aucun archivage n'a encore été enregistré sur cet appareil.
                      </p>
                    )}
                  </div>

                  <div className="pt-4 border-t border-app-border">
                    <button
                      onClick={handleExportArchive}
                      disabled={isExporting}
                      className="w-full bg-primary text-white px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-primary/90 transition-colors flex items-center justify-center shadow-sm disabled:opacity-50"
                    >
                      {isExporting ? (
                        <>
                          <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> Génération de l'archive...
                        </>
                      ) : (
                        <>
                          <Download className="w-4 h-4 mr-2" /> Exporter l'archive (.json)
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Import Card */}
                <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm flex flex-col justify-between space-y-4 hover:border-gray-300 transition-colors">
                  <div className="space-y-3">
                    <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100">
                      <Upload className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-gray-900">Restaurer / Importer une Archive</h3>
                      <p className="text-sm text-gray-500 mt-1">
                        Restaurez vos données à partir d'un fichier de sauvegarde GESTIMMO (.json) précédemment exporté.
                      </p>
                    </div>

                    <div className="p-3 bg-amber-50/70 border border-amber-200/70 rounded-xl flex items-start gap-2.5 text-xs text-amber-800">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        <strong>Attention :</strong> La restauration remplacera l'ensemble de vos données actuelles par le contenu du fichier importé.
                      </span>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-app-border space-y-2.5">
                    <label className="w-full bg-white border border-app-border text-gray-800 px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-gray-50 transition-colors flex items-center justify-center shadow-sm cursor-pointer">
                      <FileJson className="w-4 h-4 mr-2 text-primary" /> Importer un fichier de sauvegarde (.json)
                      <input
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={handleSelectImportFile}
                      />
                    </label>

                    <button
                      onClick={async () => {
                        setIsImporting(true);
                        try {
                          const ok = await syncRestoredDataToSupabase();
                          if (ok) {
                            showToast("Données synchronisées et enregistrées dans la base de données Supabase !");
                            setTimeout(() => window.location.reload(), 1200);
                          } else {
                            alert("Aucune donnée locale à synchroniser ou erreur de connexion Supabase.");
                          }
                        } catch (err) {
                          console.error(err);
                          alert("Erreur lors de la synchronisation vers la base de données.");
                        } finally {
                          setIsImporting(false);
                        }
                      }}
                      disabled={isImporting}
                      className="w-full bg-emerald-600 text-white px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-emerald-700 transition-colors flex items-center justify-center shadow-sm disabled:opacity-50"
                    >
                      {isImporting ? (
                        <>
                          <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> Enregistrement en cours...
                        </>
                      ) : (
                        <>
                          <Database className="w-4 h-4 mr-2" /> Enregistrer les données vers Supabase
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>



      {/* Add / Edit User Modal with Permissions */}
      {isAddUserModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/50 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-2xl shadow-xl overflow-hidden flex flex-col my-8 max-h-[90vh]">
            <div className="p-6 border-b border-app-border flex justify-between items-center bg-gray-50/50 shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-primary/10 text-primary rounded-xl shrink-0">
                  <UserPlus className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-gray-900">
                    {editingUser ? "Modifier l'utilisateur et ses droits" : "Nouveau membre & création automatique de compte"}
                  </h3>
                  <p className="text-xs text-gray-500">
                    {editingUser ? "Ajustez les accès et permissions pour cette personne" : "Définissez le profil et les permissions pour générer ses accès"}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsAddUserModalOpen(false)}
                className="p-1.5 hover:bg-gray-200 rounded-full text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateOrUpdateUser} className="p-6 space-y-6 overflow-y-auto flex-1">
              {/* Profile Details */}
              <div className="space-y-4">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500 flex items-center gap-2">
                  <Users className="w-4 h-4 text-primary" /> Informations du compte
                </h4>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Nom et Prénom *</label>
                    <input
                      type="text"
                      required
                      value={userName}
                      onChange={(e) => setUserName(e.target.value)}
                      placeholder="Ex: Kouame Thierry"
                      className="w-full px-3 py-2 border border-app-border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 text-gray-900"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Adresse E-mail (Identifiant) *</label>
                    <input
                      type="email"
                      required
                      value={userEmail}
                      onChange={(e) => setUserEmail(e.target.value)}
                      placeholder="Ex: thierry@immogestion-pro.ci"
                      className="w-full px-3 py-2 border border-app-border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 text-gray-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Numéro de Téléphone</label>
                    <input
                      type="tel"
                      value={userPhone}
                      onChange={(e) => setUserPhone(e.target.value)}
                      placeholder="Ex: +225 07 00 00 00 00"
                      className="w-full px-3 py-2 border border-app-border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 text-gray-900"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Rôle principal *</label>
                    <select
                      value={userRole}
                      onChange={(e) => handleRoleChange(e.target.value as any)}
                      className="w-full px-3 py-2 border border-app-border rounded-lg text-sm bg-white outline-none focus:ring-2 focus:ring-primary/20 text-gray-900 font-medium"
                    >
                      <option value="Administrateur">Administrateur (Accès total)</option>
                      <option value="Gestionnaire">Gestionnaire (Baux, Logements, Locataires)</option>
                      <option value="Comptable">Comptable (Loyers, Quittances, Reçus)</option>
                      <option value="Agent de terrain">Agent de terrain (Constats & Incidents)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Statut du compte *</label>
                    <select
                      value={userStatus}
                      onChange={(e) => setUserStatus(e.target.value as any)}
                      className="w-full px-3 py-2 border border-app-border rounded-lg text-sm bg-white outline-none focus:ring-2 focus:ring-primary/20 text-gray-900 font-medium"
                    >
                      <option value="Actif">Actif (Accès autorisé)</option>
                      <option value="Inactif">Inactif (Accès désactivé)</option>
                      <option value="En attente">En attente</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Rights & Granular Permissions */}
              <div className="space-y-3 pt-4 border-t border-app-border">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500 flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-primary" /> Droits d'utilisation de l'application
                  </h4>
                  <span className="text-xs text-gray-400">Personalisez les accès module par module</span>
                </div>

                <div className="bg-gray-50/80 rounded-xl border border-app-border overflow-hidden divide-y divide-app-border">
                  {(Object.keys(moduleLabels) as Array<keyof UserPermissionRights>).map((moduleKey) => {
                    const info = moduleLabels[moduleKey];
                    const perms = userPermissions[moduleKey];
                    return (
                      <div key={moduleKey} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white">
                        <div>
                          <p className="text-sm font-semibold text-gray-900">{info.title}</p>
                          <p className="text-xs text-gray-500">{info.desc}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs shrink-0">
                          <label className="flex items-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={perms.view}
                              onChange={() => togglePermission(moduleKey, "view")}
                              className="w-4 h-4 text-primary rounded border-gray-300 focus:ring-primary"
                            />
                            <span className="text-gray-700 font-medium">Lecture</span>
                          </label>

                          <label className="flex items-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={perms.edit}
                              onChange={() => togglePermission(moduleKey, "edit")}
                              className="w-4 h-4 text-primary rounded border-gray-300 focus:ring-primary"
                            />
                            <span className="text-gray-700 font-medium">Modification</span>
                          </label>

                          <label className="flex items-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={perms.delete}
                              onChange={() => togglePermission(moduleKey, "delete")}
                              className="w-4 h-4 text-primary rounded border-gray-300 focus:ring-primary"
                            />
                            <span className="text-gray-700 font-medium">Suppression</span>
                          </label>

                          {moduleKey === "biens" && (
                            <label className="flex items-center gap-1.5 cursor-pointer select-none bg-amber-50 px-2 py-1 rounded-md border border-amber-200 hover:bg-amber-100/70 transition-colors">
                              <input
                                type="checkbox"
                                checked={perms.viewCredentials !== false}
                                onChange={() => togglePermission(moduleKey, "viewCredentials")}
                                className="w-4 h-4 text-amber-600 rounded border-amber-300 focus:ring-amber-500"
                              />
                              <span className="text-amber-900 font-medium flex items-center gap-1">
                                <Key className="w-3.5 h-3.5 text-amber-600" /> Identifiants Espace Propriétaire
                              </span>
                            </label>
                          )}

                          {moduleKey === "locataires" && (
                            <label className="flex items-center gap-1.5 cursor-pointer select-none bg-emerald-50 px-2 py-1 rounded-md border border-emerald-200 hover:bg-emerald-100/70 transition-colors">
                              <input
                                type="checkbox"
                                checked={perms.viewCredentials !== false}
                                onChange={() => togglePermission(moduleKey, "viewCredentials")}
                                className="w-4 h-4 text-emerald-600 rounded border-emerald-300 focus:ring-emerald-500"
                              />
                              <span className="text-emerald-900 font-medium flex items-center gap-1">
                                <Key className="w-3.5 h-3.5 text-emerald-600" /> Accès Espace Locataire
                              </span>
                            </label>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-app-border shrink-0">
                <button
                  type="button"
                  onClick={() => setIsAddUserModalOpen(false)}
                  className="bg-white border border-app-border text-gray-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="bg-primary text-white px-5 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm"
                >
                  {editingUser ? "Enregistrer les modifications" : "Créer le compte & Générer l'accès"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Generated Credentials Success & View Modal */}
      {viewedCredentials && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl overflow-hidden flex flex-col p-6 space-y-5">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-emerald-100 text-emerald-600 rounded-2xl shrink-0">
                  <Key className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-gray-900">
                    {isEditingUserCreds
                      ? "Modifier les identifiants"
                      : viewedCredentials.isNew
                      ? "Compte utilisateur créé !"
                      : "Identifiants d'accès utilisateur"}
                  </h3>
                  <p className="text-xs text-gray-500">Accès généré pour l'Espace Administration</p>
                </div>
              </div>
              <button
                onClick={() => { setViewedCredentials(null); setIsEditingUserCreds(false); }}
                className="p-1.5 hover:bg-gray-100 rounded-full text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-gradient-to-br from-gray-50 to-blue-50/30 p-4 rounded-xl border border-blue-100 space-y-3">
              <div className="flex justify-between items-center pb-2 border-b border-gray-200/60 text-xs">
                <span className="text-gray-500">Utilisateur :</span>
                <span className="font-semibold text-gray-900">{viewedCredentials.user.name}</span>
              </div>
              <div className="flex justify-between items-center pb-2 border-b border-gray-200/60 text-xs">
                <span className="text-gray-500">Rôle :</span>
                <Badge variant={getRoleBadgeVariant(viewedCredentials.user.role)}>
                  {viewedCredentials.user.role}
                </Badge>
              </div>

              <div className="space-y-2.5 pt-1">
                <div>
                  <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider block mb-1">
                    Identifiant / E-mail de connexion :
                  </label>
                  {isEditingUserCreds ? (
                    <input
                      type="text"
                      data-no-upper="true"
                      value={editUserCredLogin}
                      onChange={(e) => setEditUserCredLogin(e.target.value)}
                      className="w-full bg-white border border-primary/50 rounded-lg px-3 py-2 font-mono text-sm font-semibold text-primary outline-none focus:ring-2 focus:ring-primary/20"
                    />
                  ) : (
                    <div className="bg-white border border-gray-200 rounded-lg px-3 py-2 font-mono text-sm font-semibold text-primary select-all">
                      {viewedCredentials.user.login || viewedCredentials.user.email}
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-gray-600 uppercase tracking-wider block">
                      Mot de passe :
                    </label>
                    {isEditingUserCreds && (
                      <button
                        type="button"
                        onClick={() => setEditUserCredPassword(`Gest${Math.floor(1000 + Math.random() * 9000)}!`)}
                        className="text-xs font-medium text-primary hover:underline flex items-center gap-1"
                      >
                        <RefreshCw className="w-3 h-3" /> Générer
                      </button>
                    )}
                  </div>
                  {isEditingUserCreds ? (
                    <input
                      type="text"
                      data-no-upper="true"
                      value={editUserCredPassword}
                      onChange={(e) => setEditUserCredPassword(e.target.value)}
                      className="w-full bg-white border border-primary/50 rounded-lg px-3 py-2 font-mono text-sm font-semibold text-emerald-600 outline-none focus:ring-2 focus:ring-primary/20"
                    />
                  ) : (
                    <div className="bg-white border border-gray-200 rounded-lg px-3 py-2 font-mono text-sm font-semibold text-emerald-600 select-all">
                      {viewedCredentials.user.password || "Gest1234!"}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center text-xs text-amber-800 bg-amber-50 p-3 rounded-xl border border-amber-200">
              <CheckCircle2 className="w-4 h-4 text-amber-600 mr-2 shrink-0" />
              Cet utilisateur peut désormais se connecter sur la page de Connexion avec ces accès.
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 flex-wrap">
              {isEditingUserCreds ? (
                <>
                  <button
                    type="button"
                    disabled={isSavingUserCreds}
                    onClick={() => setIsEditingUserCreds(false)}
                    className="bg-white border border-app-border text-gray-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    disabled={isSavingUserCreds}
                    onClick={handleSaveUserCreds}
                    className="bg-primary text-white px-5 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    {isSavingUserCreds ? "Enregistrement..." : "Enregistrer"}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleStartEditUserCreds}
                    className="bg-white border border-app-border text-gray-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors flex items-center gap-1.5 shadow-sm"
                  >
                    <Edit3 className="w-4 h-4 text-primary" /> Modifier
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const textToCopy = `Bonjour ${viewedCredentials.user.name},\nVoici vos accès pour l'Espace Administration GESTIMMO :\nIdentifiant: ${viewedCredentials.user.login || viewedCredentials.user.email}\nMot de passe: ${viewedCredentials.user.password || "Gest1234!"}`;
                      navigator.clipboard.writeText(textToCopy);
                      setIsCopied(true);
                      setTimeout(() => setIsCopied(false), 3000);
                    }}
                    className="bg-white border border-app-border text-gray-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors flex items-center shadow-sm"
                  >
                    {isCopied ? <Check className="w-4 h-4 mr-2 text-emerald-600" /> : <Copy className="w-4 h-4 mr-2 text-gray-500" />}
                    {isCopied ? "Copié !" : "Copier les accès"}
                  </button>

                  <button
                    type="button"
                    onClick={() => { setViewedCredentials(null); setIsEditingUserCreds(false); }}
                    className="bg-primary text-white px-5 py-2 rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm"
                  >
                    Fermer
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete User Confirmation Modal */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-xl overflow-hidden flex flex-col p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-red-100 text-red-600 rounded-full shrink-0">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-900">Supprimer l'utilisateur</h3>
                <p className="text-xs text-gray-500">Action irréversible</p>
              </div>
            </div>
            <p className="text-sm text-gray-600">
              Êtes-vous sûr de vouloir retirer l'utilisateur <strong className="text-gray-900">{userToDelete.name}</strong> ({userToDelete.email}) de l'équipe de votre entreprise ?
            </p>
            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => setUserToDelete(null)}
                className="bg-white border border-app-border text-gray-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors"
              >
                Annuler
              </button>
              <button
                onClick={() => handleDeleteUser(userToDelete.id)}
                className="bg-red-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-red-700 transition-colors shadow-sm"
              >
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Restore Confirmation Modal */}
      {isRestoreModalOpen && importPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl overflow-hidden flex flex-col p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-amber-100 text-amber-700 rounded-xl shrink-0">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-gray-900">Confirmer la restauration des données</h3>
                  <p className="text-xs text-gray-500">Remplacement de la base de données</p>
                </div>
              </div>
              <button
                onClick={() => setIsRestoreModalOpen(false)}
                className="p-1.5 hover:bg-gray-100 rounded-full text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-amber-50 p-4 rounded-xl border border-amber-200 text-xs text-amber-900 space-y-2">
              <p className="font-semibold text-sm text-amber-950 flex items-center">
                <AlertCircle className="w-4 h-4 mr-1.5 text-amber-700 shrink-0" /> Action à fort impact
              </p>
              <p>
                La restauration des données va <strong>écraser définitivement</strong> la base de données actuelle pour réinstaller les données du fichier importé.
              </p>
            </div>

            <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 text-xs space-y-2">
              <p className="font-semibold text-gray-700 text-xs uppercase tracking-wider mb-2">Aperçu du fichier d'archive :</p>
              <div className="flex justify-between border-b border-gray-200 pb-1.5">
                <span className="text-gray-500">Application :</span>
                <span className="font-semibold text-gray-900">{importPreview.appName || "GESTIMMO"}</span>
              </div>
              {importPreview.formattedDate && (
                <div className="flex justify-between border-b border-gray-200 pb-1.5">
                  <span className="text-gray-500">Date d'exportation :</span>
                  <span className="font-semibold text-gray-900">{importPreview.formattedDate}</span>
                </div>
              )}
              <div className="flex justify-between pb-1">
                <span className="text-gray-500">Tables de données trouvées :</span>
                <span className="font-semibold text-emerald-600">
                  {Object.keys(importPreview.storage || importPreview).filter((k) => k.startsWith("gestimmo_")).length} module(s)
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setIsRestoreModalOpen(false)}
                className="bg-white border border-app-border text-gray-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors"
              >
                Annuler
              </button>
              <button
                onClick={handleConfirmRestore}
                disabled={isImporting}
                className="bg-amber-600 text-white px-5 py-2 rounded-lg text-sm font-medium hover:bg-amber-700 transition-colors shadow-sm flex items-center disabled:opacity-50"
              >
                {isImporting ? (
                  <>
                    <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> Restauration...
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4 mr-2" /> Restaurer les données
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


