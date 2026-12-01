"use client";

import { useState, useEffect, useMemo } from "react";
import {
  History,
  Users,
  UserSquare,
  UserCog,
  Search,
  RefreshCw,
  Download,
  Trash2,
  LogIn,
  LogOut,
  Monitor,
  Smartphone,
  Tablet,
  Clock,
  ShieldAlert,
  CheckCircle2,
  X,
  Calendar,
  ListChecks,
  Activity,
} from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { AccessDeniedCard } from "@/components/ui/AccessDeniedCard";
import { usePermissions } from "@/hooks/usePermissions";
import { loadAllDataFromDatabase } from "@/lib/dataService";
import {
  ConnectionHistoryEntry,
  ConnectionUserCategory,
  getConnectionHistory,
  ensureCurrentActiveSessionsLogged,
  clearConnectionHistory,
  formatConnectionTimestamp,
} from "@/lib/connectionHistory";

interface AccountSummaryRow {
  id: string;
  name: string;
  login: string;
  phone: string;
  userType: ConnectionUserCategory;
  roleLabel: string;
  contextInfo?: string;
  totalLogins: number;
  lastLoginAt: string | null;
  lastDevice: string;
  lastStatus: "SUCCÈS" | "REFUSÉ" | null;
}

export default function ConnexionsHistoryPage() {
  const { can, isGerant } = usePermissions();

  const [entries, setEntries] = useState<ConnectionHistoryEntry[]>([]);
  const [accountsSummary, setAccountsSummary] = useState<AccountSummaryRow[]>([]);
  const [viewMode, setViewMode] = useState<"journal" | "comptes">("journal");
  const [profileFilter, setProfileFilter] = useState<"ALL" | ConnectionUserCategory>("ALL");
  const [actionFilter, setActionFilter] = useState<"ALL" | "CONNEXION" | "DECONNEXION" | "REFUSÉ">("ALL");
  const [periodFilter, setPeriodFilter] = useState<"all" | "today" | "7d" | "30d">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  };

  const buildAccountSummaryList = (historyList: ConnectionHistoryEntry[]): AccountSummaryRow[] => {
    if (typeof window === "undefined") return [];

    const summaryMap = new Map<string, AccountSummaryRow>();

    const registerBaseAccount = (acc: {
      id: string;
      name: string;
      login?: string;
      phone?: string;
      userType: ConnectionUserCategory;
      roleLabel: string;
      contextInfo?: string;
    }) => {
      if (!acc.name) return;
      const key = `${acc.userType}:${(acc.id || acc.name).toString().trim().toLowerCase()}`;
      if (!summaryMap.has(key)) {
        summaryMap.set(key, {
          id: acc.id || key,
          name: acc.name,
          login: acc.login || "",
          phone: acc.phone || "",
          userType: acc.userType,
          roleLabel: acc.roleLabel,
          contextInfo: acc.contextInfo,
          totalLogins: 0,
          lastLoginAt: null,
          lastDevice: "—",
          lastStatus: null,
        });
      }
    };

    try {
      const tenantsRaw = JSON.parse(localStorage.getItem("gestimmo_locataires") || "[]");
      if (Array.isArray(tenantsRaw)) {
        tenantsRaw.forEach((t: any) => {
          if (!t || !t.name) return;
          const ctx = [t.unit, t.property].filter((v) => v && v !== "-").join(" • ");
          registerBaseAccount({
            id: String(t.id || t.name),
            name: t.name,
            login: t.login || t.email || "",
            phone: t.phone || "",
            userType: "LOCATAIRE",
            roleLabel: "Locataire",
            contextInfo: ctx || undefined,
          });
        });
      }
    } catch {}

    try {
      const ownersRaw = JSON.parse(localStorage.getItem("gestimmo_proprietaires") || "[]");
      if (Array.isArray(ownersRaw)) {
        ownersRaw.forEach((o: any) => {
          if (!o || !o.name) return;
          registerBaseAccount({
            id: String(o.id || o.name),
            name: o.name,
            login: o.login || o.email || "",
            phone: o.phone || "",
            userType: "PROPRIETAIRE",
            roleLabel: "Propriétaire",
          });
        });
      }
    } catch {}

    try {
      const equipeRaw = JSON.parse(localStorage.getItem("gestimmo_equipe") || "[]");
      if (Array.isArray(equipeRaw)) {
        equipeRaw.forEach((m: any) => {
          if (!m || !m.name) return;
          registerBaseAccount({
            id: String(m.id || m.name),
            name: m.name,
            login: m.login || m.email || "",
            phone: m.phone || "",
            userType: "GERANT",
            roleLabel: m.role || "Gérant",
          });
        });
      }
    } catch {}

    // Agréger les événements réels de connexion par utilisateur
    historyList.forEach((ev) => {
      if (ev.action !== "CONNEXION") return;
      const directKey = `${ev.userType}:${(ev.userId || ev.userName).toString().trim().toLowerCase()}`;
      let target = summaryMap.get(directKey);

      if (!target) {
        const normName = ev.userName.trim().toLowerCase();
        target = Array.from(summaryMap.values()).find(
          (row) => row.userType === ev.userType && row.name.trim().toLowerCase() === normName
        );
      }

      if (!target) {
        target = {
          id: ev.userId || directKey,
          name: ev.userName,
          login: ev.userLogin || "",
          phone: ev.userPhone || "",
          userType: ev.userType,
          roleLabel: ev.roleLabel,
          contextInfo: ev.contextInfo,
          totalLogins: 0,
          lastLoginAt: null,
          lastDevice: "—",
          lastStatus: null,
        };
        summaryMap.set(directKey, target);
      }

      if (ev.status === "SUCCÈS") {
        target.totalLogins += 1;
      }
      if (!target.lastLoginAt || new Date(ev.timestamp).getTime() > new Date(target.lastLoginAt).getTime()) {
        target.lastLoginAt = ev.timestamp;
        target.lastDevice = `${ev.deviceType} • ${ev.deviceLabel}`;
        target.lastStatus = ev.status;
      }
    });

    return Array.from(summaryMap.values()).sort((a, b) => {
      if (a.lastLoginAt && b.lastLoginAt) {
        return new Date(b.lastLoginAt).getTime() - new Date(a.lastLoginAt).getTime();
      }
      if (a.lastLoginAt) return -1;
      if (b.lastLoginAt) return 1;
      return a.name.localeCompare(b.name, "fr");
    });
  };

  const loadHistory = () => {
    const list = ensureCurrentActiveSessionsLogged();
    setEntries(list);
    setAccountsSummary(buildAccountSummaryList(list));
  };

  useEffect(() => {
    loadHistory();

    loadAllDataFromDatabase()
      .then(() => {
        const list = getConnectionHistory();
        setEntries(list);
        setAccountsSummary(buildAccountSummaryList(list));
      })
      .catch(() => {});

    const handleSync = () => {
      const list = getConnectionHistory();
      setEntries(list);
      setAccountsSummary(buildAccountSummaryList(list));
    };

    window.addEventListener("storage", handleSync);
    window.addEventListener("gestimmo_connection_history_updated", handleSync);
    window.addEventListener("gestimmo_auth_changed", handleSync);

    return () => {
      window.removeEventListener("storage", handleSync);
      window.removeEventListener("gestimmo_connection_history_updated", handleSync);
      window.removeEventListener("gestimmo_auth_changed", handleSync);
    };
  }, []);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await loadAllDataFromDatabase(true);
    } catch {}
    loadHistory();
    setTimeout(() => {
      setIsRefreshing(false);
      showToast("Historique des connexions actualisé.");
    }, 300);
  };

  const handleClearHistory = () => {
    if (entries.length === 0) return;
    if (
      window.confirm(
        "Voulez-vous vraiment vider l'historique des connexions enregistré sur cet espace ?"
      )
    ) {
      clearConnectionHistory();
      const empty: ConnectionHistoryEntry[] = [];
      setEntries(empty);
      setAccountsSummary(buildAccountSummaryList(empty));
      showToast("Historique des connexions effacé.");
    }
  };

  // KPIs
  const kpis = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const loginsOnly = entries.filter((e) => e.action === "CONNEXION" && e.status === "SUCCÈS");

    const todayCount = loginsOnly.filter(
      (e) => new Date(e.timestamp).getTime() >= startOfToday
    ).length;

    const tenantsLogins = loginsOnly.filter((e) => e.userType === "LOCATAIRE");
    const ownersLogins = loginsOnly.filter((e) => e.userType === "PROPRIETAIRE");
    const managersLogins = loginsOnly.filter((e) => e.userType === "GERANT");

    return {
      totalLogins: loginsOnly.length,
      todayCount,
      tenantsCount: tenantsLogins.length,
      tenantsUnique: new Set(tenantsLogins.map((e) => e.userName.toLowerCase())).size,
      ownersCount: ownersLogins.length,
      ownersUnique: new Set(ownersLogins.map((e) => e.userName.toLowerCase())).size,
      managersCount: managersLogins.length,
      managersUnique: new Set(managersLogins.map((e) => e.userName.toLowerCase())).size,
    };
  }, [entries]);

  // Filtered Journal Entries
  const filteredEntries = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const q = searchQuery.trim().toLowerCase();

    return entries.filter((entry) => {
      if (profileFilter !== "ALL" && entry.userType !== profileFilter) return false;

      if (actionFilter === "CONNEXION" && (entry.action !== "CONNEXION" || entry.status !== "SUCCÈS")) return false;
      if (actionFilter === "DECONNEXION" && entry.action !== "DECONNEXION") return false;
      if (actionFilter === "REFUSÉ" && entry.status !== "REFUSÉ") return false;

      if (periodFilter !== "all") {
        const ts = new Date(entry.timestamp).getTime();
        if (periodFilter === "today" && ts < startOfToday.getTime()) return false;
        if (periodFilter === "7d" && now - ts > 7 * 24 * 3600 * 1000) return false;
        if (periodFilter === "30d" && now - ts > 30 * 24 * 3600 * 1000) return false;
      }

      if (q) {
        const hay = [
          entry.userName,
          entry.userLogin,
          entry.userPhone,
          entry.roleLabel,
          entry.contextInfo,
          entry.deviceLabel,
          entry.deviceType,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [entries, profileFilter, actionFilter, periodFilter, searchQuery]);

  // Filtered Accounts Summary
  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accountsSummary.filter((acc) => {
      if (profileFilter !== "ALL" && acc.userType !== profileFilter) return false;
      if (q) {
        const hay = [acc.name, acc.login, acc.phone, acc.roleLabel, acc.contextInfo, acc.lastDevice]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [accountsSummary, profileFilter, searchQuery]);

  const handleExportCsv = () => {
    const rows: string[][] = [
      ["Date", "Heure", "Utilisateur", "Profil", "Rôle", "Identifiant", "Téléphone", "Logement / Bien", "Action", "Statut", "Appareil"],
    ];

    filteredEntries.forEach((e) => {
      const dt = formatConnectionTimestamp(e.timestamp);
      rows.push([
        dt.dateFormatted,
        dt.timeFormatted,
        e.userName,
        e.userType,
        e.roleLabel,
        e.userLogin || "",
        e.userPhone || "",
        e.contextInfo || "",
        e.action,
        e.status,
        `${e.deviceType} (${e.deviceLabel})`,
      ]);
    });

    const csvContent =
      "\uFEFF" +
      rows
        .map((r) => r.map((cell) => `"${String(cell || "").replace(/"/g, '""')}"`).join(";"))
        .join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Historique_Connexions_GESTIMMO_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast("Export CSV téléchargé avec succès.");
  };

  const getProfileBadge = (userType: ConnectionUserCategory, roleLabel: string) => {
    if (userType === "LOCATAIRE") {
      return (
        <Badge variant="info" dot>
          {roleLabel || "Locataire"}
        </Badge>
      );
    }
    if (userType === "PROPRIETAIRE") {
      return (
        <Badge variant="warning" dot>
          {roleLabel || "Propriétaire"}
        </Badge>
      );
    }
    return (
      <Badge variant="success" dot>
        {roleLabel || "Gérant"}
      </Badge>
    );
  };

  const getDeviceIcon = (deviceType: ConnectionHistoryEntry["deviceType"]) => {
    if (deviceType === "Mobile") return <Smartphone className="h-4 w-4 text-gray-400 shrink-0" />;
    if (deviceType === "Tablette") return <Tablet className="h-4 w-4 text-gray-400 shrink-0" />;
    return <Monitor className="h-4 w-4 text-gray-400 shrink-0" />;
  };

  if (isGerant || !can("parametres", "view")) {
    return (
      <AccessDeniedCard
        title="Accès réservé à l'Administration"
        message="La consultation de l'historique des connexions des locataires, propriétaires et gérants est réservée aux administrateurs disposant des droits de supervision."
      />
    );
  }

  return (
    <div className="space-y-6 pt-12 md:pt-0 pb-12 font-sans">
      {/* Toast feedback */}
      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 bg-gray-900 text-white px-5 py-3 rounded-xl shadow-2xl flex items-center gap-3 border border-gray-700 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span className="text-sm font-medium">{toastMsg}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-gray-900">Historique des connexions</h1>
            <Badge variant="info" dot>
              Audit temps réel
            </Badge>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Suivez les connexions et déconnexions des locataires, propriétaires et gérants sur la plateforme.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleRefresh}
            className="bg-white border border-app-border text-gray-700 px-3.5 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors flex items-center shadow-sm"
          >
            <RefreshCw className={`h-4 w-4 mr-2 text-primary ${isRefreshing ? "animate-spin" : ""}`} />
            Actualiser
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredEntries.length === 0}
            className="bg-white border border-app-border text-gray-700 px-3.5 py-2 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors flex items-center shadow-sm disabled:opacity-50"
          >
            <Download className="h-4 w-4 mr-2 text-primary" />
            Exporter CSV
          </button>

          {entries.length > 0 && (
            <button
              type="button"
              onClick={handleClearHistory}
              className="bg-white border border-app-border text-gray-600 px-3.5 py-2 rounded-lg text-sm font-medium hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition-colors flex items-center shadow-sm"
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Vider
            </button>
          )}
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6">
        <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Connexions totales</p>
            <p className="text-2xl font-bold text-gray-900 mt-2">{kpis.totalLogins}</p>
            <p className="text-xs text-emerald-600 font-medium mt-1">
              {kpis.todayCount} aujourd&apos;hui
            </p>
          </div>
          <div className="p-3 rounded-xl bg-primary/10 text-primary">
            <History className="h-5 w-5" />
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Locataires</p>
            <p className="text-2xl font-bold text-gray-900 mt-2">{kpis.tenantsCount}</p>
            <p className="text-xs text-gray-500 mt-1">
              {kpis.tenantsUnique} compte{kpis.tenantsUnique > 1 ? "s" : ""} actif{kpis.tenantsUnique > 1 ? "s" : ""}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-blue-50 text-blue-600">
            <Users className="h-5 w-5" />
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Propriétaires</p>
            <p className="text-2xl font-bold text-gray-900 mt-2">{kpis.ownersCount}</p>
            <p className="text-xs text-gray-500 mt-1">
              {kpis.ownersUnique} bailleur{kpis.ownersUnique > 1 ? "s" : ""} connecté{kpis.ownersUnique > 1 ? "s" : ""}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 text-amber-600">
            <UserSquare className="h-5 w-5" />
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl border border-app-border shadow-sm flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Gérants &amp; Équipe</p>
            <p className="text-2xl font-bold text-gray-900 mt-2">{kpis.managersCount}</p>
            <p className="text-xs text-gray-500 mt-1">
              {kpis.managersUnique} collaborateur{kpis.managersUnique > 1 ? "s" : ""}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 text-emerald-600">
            <UserCog className="h-5 w-5" />
          </div>
        </div>
      </div>

      {/* Data Table Card */}
      <div className="bg-white rounded-2xl border border-app-border shadow-sm overflow-hidden flex flex-col">
        {/* Table Header: View switch + Profile Tabs + Search & Filters */}
        <div className="p-6 border-b border-app-border space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Profile Tabs */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setProfileFilter("ALL")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  profileFilter === "ALL"
                    ? "bg-primary text-white shadow-xs"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                Tous ({viewMode === "journal" ? entries.length : accountsSummary.length})
              </button>
              <button
                type="button"
                onClick={() => setProfileFilter("LOCATAIRE")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                  profileFilter === "LOCATAIRE"
                    ? "bg-primary text-white shadow-xs"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Locataires (
                {viewMode === "journal"
                  ? entries.filter((e) => e.userType === "LOCATAIRE").length
                  : accountsSummary.filter((a) => a.userType === "LOCATAIRE").length}
                )
              </button>
              <button
                type="button"
                onClick={() => setProfileFilter("PROPRIETAIRE")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                  profileFilter === "PROPRIETAIRE"
                    ? "bg-primary text-white shadow-xs"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                <UserSquare className="w-3.5 h-3.5" />
                Propriétaires (
                {viewMode === "journal"
                  ? entries.filter((e) => e.userType === "PROPRIETAIRE").length
                  : accountsSummary.filter((a) => a.userType === "PROPRIETAIRE").length}
                )
              </button>
              <button
                type="button"
                onClick={() => setProfileFilter("GERANT")}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                  profileFilter === "GERANT"
                    ? "bg-primary text-white shadow-xs"
                    : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                <UserCog className="w-3.5 h-3.5" />
                Gérants &amp; Équipe (
                {viewMode === "journal"
                  ? entries.filter((e) => e.userType === "GERANT").length
                  : accountsSummary.filter((a) => a.userType === "GERANT").length}
                )
              </button>
            </div>

            {/* View mode switcher */}
            <div className="inline-flex items-center p-1 bg-gray-100 rounded-xl border border-app-border self-start lg:self-auto">
              <button
                type="button"
                onClick={() => setViewMode("journal")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                  viewMode === "journal"
                    ? "bg-white text-gray-900 shadow-xs"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                <Activity className="w-3.5 h-3.5 text-primary" />
                Journal chronologique
              </button>
              <button
                type="button"
                onClick={() => setViewMode("comptes")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                  viewMode === "comptes"
                    ? "bg-white text-gray-900 shadow-xs"
                    : "text-gray-600 hover:text-gray-900"
                }`}
              >
                <ListChecks className="w-3.5 h-3.5 text-primary" />
                Dernière connexion par compte
              </button>
            </div>
          </div>

          {/* Search & Secondary Filters */}
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher par nom, identifiant, téléphone, logement ou appareil..."
                className="w-full pl-9 pr-8 py-2 bg-gray-50 border border-app-border rounded-lg text-xs text-gray-900 outline-none focus:ring-2 focus:ring-primary/20 focus:bg-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {viewMode === "journal" && (
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-gray-400" />
                  <select
                    value={periodFilter}
                    onChange={(e) => setPeriodFilter(e.target.value as any)}
                    className="px-3 py-2 bg-white border border-app-border rounded-lg text-xs font-medium text-gray-700 outline-none focus:ring-2 focus:ring-primary/20"
                  >
                    <option value="all">Toutes les dates</option>
                    <option value="today">Aujourd&apos;hui</option>
                    <option value="7d">7 derniers jours</option>
                    <option value="30d">30 derniers jours</option>
                  </select>
                </div>

                <select
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value as any)}
                  className="px-3 py-2 bg-white border border-app-border rounded-lg text-xs font-medium text-gray-700 outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="ALL">Tous les événements</option>
                  <option value="CONNEXION">Connexions réussies</option>
                  <option value="DECONNEXION">Déconnexions</option>
                  <option value="REFUSÉ">Accès refusés</option>
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Table Body: Journal Mode OR Account Summary Mode */}
        {viewMode === "journal" ? (
          <div className="overflow-x-auto">
            {filteredEntries.length > 0 ? (
              <table className="w-full text-left border-collapse">
                <thead className="bg-primary-50/30 text-xs text-gray-500 uppercase tracking-wider border-b border-app-border">
                  <tr>
                    <th className="px-6 py-4 font-medium">Utilisateur</th>
                    <th className="px-6 py-4 font-medium text-center">Profil / Rôle</th>
                    <th className="px-6 py-4 font-medium text-center">Événement</th>
                    <th className="px-6 py-4 font-medium text-center">Date &amp; Heure</th>
                    <th className="px-6 py-4 font-medium text-center">Appareil</th>
                    <th className="px-6 py-4 font-medium text-right">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-app-border">
                  {filteredEntries.map((entry) => {
                    const dt = formatConnectionTimestamp(entry.timestamp);
                    const initials = entry.userName
                      .split(" ")
                      .map((p) => p[0])
                      .slice(0, 2)
                      .join("")
                      .toUpperCase();

                    return (
                      <tr key={entry.id} className="hover:bg-gray-50/50 transition-colors group">
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-primary/10 text-primary font-bold text-xs flex items-center justify-center shrink-0">
                              {initials || "US"}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-gray-900 truncate max-w-[220px]" title={entry.userName}>
                                {entry.userName}
                              </p>
                              <p className="text-xs text-gray-500 truncate max-w-[240px]" title={entry.userLogin || entry.userPhone}>
                                {entry.userLogin || entry.userPhone || "—"}
                              </p>
                              {entry.contextInfo && (
                                <p className="text-[11px] text-primary font-medium truncate max-w-[240px]" title={entry.contextInfo}>
                                  {entry.contextInfo}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="px-6 py-4 whitespace-nowrap text-sm text-center">
                          {getProfileBadge(entry.userType, entry.roleLabel)}
                        </td>

                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 text-center">
                          <div className="inline-flex items-center gap-1.5 font-medium">
                            {entry.status === "REFUSÉ" ? (
                              <>
                                <ShieldAlert className="h-4 w-4 text-red-500" />
                                <span className="text-red-700">Tentative bloquée</span>
                              </>
                            ) : entry.action === "DECONNEXION" ? (
                              <>
                                <LogOut className="h-4 w-4 text-gray-400" />
                                <span className="text-gray-600">Déconnexion</span>
                              </>
                            ) : (
                              <>
                                <LogIn className="h-4 w-4 text-emerald-600" />
                                <span className="text-gray-900">Connexion</span>
                              </>
                            )}
                          </div>
                          {entry.reason && (
                            <p className="text-[11px] text-red-500 mt-0.5">{entry.reason}</p>
                          )}
                        </td>

                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 text-center">
                          <div className="font-semibold text-gray-900">
                            {dt.dateFormatted} à {dt.timeFormatted}
                          </div>
                          <div className="text-[11px] text-gray-400 flex items-center justify-center gap-1 mt-0.5">
                            <Clock className="w-3 h-3" />
                            <span>{dt.relative}</span>
                          </div>
                        </td>

                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            {getDeviceIcon(entry.deviceType)}
                            <span>{entry.deviceLabel}</span>
                          </div>
                          <div className="text-[11px] text-gray-400">{entry.deviceType}</div>
                        </td>

                        <td className="px-6 py-4 whitespace-nowrap text-sm text-right">
                          {entry.status === "REFUSÉ" ? (
                            <Badge variant="danger" dot>
                              Refusée
                            </Badge>
                          ) : entry.action === "DECONNEXION" ? (
                            <Badge variant="default" dot>
                              Déconnecté
                            </Badge>
                          ) : (
                            <Badge variant="success" dot>
                              Réussie
                            </Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="p-12 text-center space-y-3">
                <div className="w-12 h-12 rounded-full bg-gray-100 text-gray-400 mx-auto flex items-center justify-center">
                  <History className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-gray-900">Aucune connexion enregistrée</h3>
                  <p className="text-sm text-gray-500 mt-1 max-w-md mx-auto">
                    {searchQuery || profileFilter !== "ALL" || actionFilter !== "ALL" || periodFilter !== "all"
                      ? "Aucun événement ne correspond à vos filtres actuels."
                      : "Dès qu'un locataire, un propriétaire ou un gérant se connecte ou se déconnecte, son activité apparaît automatiquement ici."}
                  </p>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            {filteredAccounts.length > 0 ? (
              <table className="w-full text-left border-collapse">
                <thead className="bg-primary-50/30 text-xs text-gray-500 uppercase tracking-wider border-b border-app-border">
                  <tr>
                    <th className="px-6 py-4 font-medium">Compte utilisateur</th>
                    <th className="px-6 py-4 font-medium text-center">Profil / Rôle</th>
                    <th className="px-6 py-4 font-medium text-center">Nb connexions</th>
                    <th className="px-6 py-4 font-medium text-center">Dernière connexion</th>
                    <th className="px-6 py-4 font-medium text-center">Dernier appareil</th>
                    <th className="px-6 py-4 font-medium text-right">Activité</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-app-border">
                  {filteredAccounts.map((acc) => {
                    const dt = acc.lastLoginAt ? formatConnectionTimestamp(acc.lastLoginAt) : null;
                    const initials = acc.name
                      .split(" ")
                      .map((p) => p[0])
                      .slice(0, 2)
                      .join("")
                      .toUpperCase();

                    return (
                      <tr key={`${acc.userType}-${acc.id}`} className="hover:bg-gray-50/50 transition-colors">
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-primary/10 text-primary font-bold text-xs flex items-center justify-center shrink-0">
                              {initials || "US"}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-gray-900 truncate max-w-[220px]" title={acc.name}>
                                {acc.name}
                              </p>
                              <p className="text-xs text-gray-500 truncate max-w-[240px]">
                                {acc.login || acc.phone || "—"}
                              </p>
                              {acc.contextInfo && (
                                <p className="text-[11px] text-primary font-medium truncate max-w-[240px]">
                                  {acc.contextInfo}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="px-6 py-4 whitespace-nowrap text-sm text-center">
                          {getProfileBadge(acc.userType, acc.roleLabel)}
                        </td>

                        <td className="px-6 py-4 whitespace-nowrap text-sm text-center font-bold text-gray-900">
                          {acc.totalLogins}
                        </td>

                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 text-center">
                          {dt ? (
                            <>
                              <div className="font-semibold text-gray-900">
                                {dt.dateFormatted} à {dt.timeFormatted}
                              </div>
                              <div className="text-[11px] text-gray-400">{dt.relative}</div>
                            </>
                          ) : (
                            <span className="text-xs text-gray-400">Aucune connexion enregistrée</span>
                          )}
                        </td>

                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600 text-center">
                          {acc.lastDevice}
                        </td>

                        <td className="px-6 py-4 whitespace-nowrap text-sm text-right">
                          {acc.totalLogins > 0 ? (
                            <Badge variant="success" dot>
                              Actif
                            </Badge>
                          ) : acc.lastStatus === "REFUSÉ" ? (
                            <Badge variant="danger" dot>
                              Bloqué
                            </Badge>
                          ) : (
                            <Badge variant="default" dot>
                              Jamais connecté
                            </Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="p-12 text-center text-sm text-gray-500">
                Aucun compte trouvé pour ce filtre.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
