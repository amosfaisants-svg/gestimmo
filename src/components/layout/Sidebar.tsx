"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  Building,
  Home,
  Users,
  FileText,
  CreditCard,
  UserSquare,
  ArrowRightLeft,
  DoorOpen,
  UserCog,
  BarChart3,
  Bell,
  Settings,
  Menu,
  X,
  LogOut,
  History
} from "lucide-react";
import { useState, useEffect } from "react";
import { usePermissions } from "@/hooks/usePermissions";

const allNavItems = [
  { name: "Dashboard", href: "/app", icon: LayoutDashboard, moduleKey: null, gerantName: "Espace Gérant" },
  { name: "Appartements", href: "/app/logements", icon: Building, moduleKey: "biens" as const, gerantName: "Mes Appartements" },
  { name: "Biens", href: "/app/biens", icon: Home, moduleKey: "biens" as const, adminOnly: true },
  { name: "Locataires", href: "/app/locataires", icon: Users, moduleKey: "locataires" as const, gerantName: "Mes Locataires" },
  { name: "Baux/Contrats", href: "/app/baux", icon: FileText, moduleKey: "baux" as const, gerantName: "Mes Baux/Contrats" },
  { name: "Paiements", href: "/app/paiements", icon: CreditCard, moduleKey: "paiements" as const, gerantName: "Reçus & Paiements" },
  { name: "Propriétaires", href: "/app/proprietaires", icon: UserSquare, moduleKey: "biens" as const, adminOnly: true },
  { name: "Reversements & relevés", href: "/app/reversements", icon: ArrowRightLeft, moduleKey: "paiements" as const, adminOnly: true },
  { name: "Résiliations", href: "/app/resiliations", icon: DoorOpen, moduleKey: "baux" as const, adminOnly: true },
  { name: "Gérants", href: "/app/gerants", icon: UserCog, moduleKey: "parametres" as const, adminOnly: true },
  { name: "Rapports", href: "/app/rapports", icon: BarChart3, moduleKey: "paiements" as const, adminOnly: true },
  { name: "Historique connexions", href: "/app/connexions", icon: History, moduleKey: "parametres" as const, adminOnly: true },
  { name: "Notifications", href: "/app/notifications", icon: Bell, moduleKey: null },
  { name: "Paramètres", href: "/app/parametres", icon: Settings, moduleKey: "parametres" as const, adminOnly: true },
];

import { clearPortalSession, getPortalSession, getActiveCompanyId, setPortalSession } from "@/lib/authSession";
import { getStoredCompanyInfo } from "@/lib/companyInfo";
import { isSuperAdminMenuAllowedForAgency, getSuperAdminCredentials } from "@/lib/superAdminService";
import { ShieldCheck } from "lucide-react";

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const { currentUser, can, isGerant } = usePermissions();
  const [isSuperAdminSession, setIsSuperAdminSession] = useState(false);

  const handleLogout = () => {
    clearPortalSession("ADMIN");
    window.location.href = "/connexion";
  };

  const userRole = currentUser?.role || (isGerant ? "Gérant" : "Administrateur");
  const userName = currentUser?.name || (isGerant ? "Sarah Kone" : "NGBONTTI");
  const userInitials = userName.split(" ").map((n: string) => n[0]).slice(0, 2).join("").toUpperCase() || "AD";

  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [companyInfo, setCompanyInfo] = useState<{ name: string; logo: string } | null>(null);

  useEffect(() => {
    const updateCount = () => {
      try {
        const raw = localStorage.getItem("gestimmo_notifications");
        if (raw) {
          const list = JSON.parse(raw);
          if (Array.isArray(list)) {
            setUnreadNotifCount(list.filter((n: any) => !n.read).length);
          }
        } else {
          setUnreadNotifCount(2); // default unread count
        }
      } catch (e) { }
    };

    const updateCompany = () => {
      try {
        const info = getStoredCompanyInfo();
        setCompanyInfo(info);
        const activeCompId = (currentUser as any)?.companyId || getActiveCompanyId();
        const allowed = isSuperAdminMenuAllowedForAgency(
          activeCompId,
          currentUser?.email || currentUser?.login
        );
        setIsSuperAdminSession(allowed);
      } catch (e) { }
    };

    updateCount();
    updateCompany();

    window.addEventListener("storage", updateCount);
    window.addEventListener("storage", updateCompany);
    window.addEventListener("gestimmo_company_updated", updateCompany as any);
    window.addEventListener("gestimmo_saas_agencies_updated", updateCompany as any);
    window.addEventListener("gestimmo_messages_updated", updateCount);
    window.addEventListener("gestimmo_notifications_updated", updateCount);

    return () => {
      window.removeEventListener("storage", updateCount);
      window.removeEventListener("storage", updateCompany);
      window.removeEventListener("gestimmo_company_updated", updateCompany as any);
      window.removeEventListener("gestimmo_saas_agencies_updated", updateCompany as any);
      window.removeEventListener("gestimmo_messages_updated", updateCount);
      window.removeEventListener("gestimmo_notifications_updated", updateCount);
    };
  }, [currentUser]);

  // Filter nav items based on user permissions & gerant status
  const navItems = allNavItems
    .filter((item) => {
      if (isGerant && item.adminOnly) return false;
      if (!item.moduleKey) return true;
      return can(item.moduleKey, "view");
    })
    .map((item) => ({
      ...item,
      name: isGerant && item.gerantName ? item.gerantName : item.name,
    }));

  return (
    <>
      {/* Barre supérieure mobile */}
      <div className="md:hidden fixed top-0 inset-x-0 z-40 h-14 bg-white border-b border-app-border px-3 flex items-center justify-between shadow-xs print:hidden">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="p-2 -ml-1 rounded-lg text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
          aria-label="Ouvrir le menu"
        >
          {isOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          <span className="text-xs font-semibold text-gray-700">Menu</span>
        </button>

        <div className="flex items-center gap-1.5 min-w-0 px-1">
          <span className="text-sm font-bold text-primary tracking-tight truncate max-w-[120px] sm:max-w-[180px]">
            {companyInfo?.name || "GESTIMMO"}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="w-7 h-7 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center text-[11px] shrink-0">
            {userInitials}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 transition-colors cursor-pointer shrink-0"
            title="Se déconnecter"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Déconnexion</span>
          </button>
        </div>
      </div>

      {/* Sidebar */}
      <div
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-64 h-[100dvh] max-h-[100dvh] overflow-y-auto bg-white border-r border-app-border flex flex-col transform transition-transform duration-200 ease-in-out md:translate-x-0 md:static md:h-screen print:hidden",
          isOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
        )}
      >
        <div className="p-6 flex items-center justify-between">
          <div className="flex items-center space-x-3 min-w-0">
            {companyInfo?.logo ? (
              <img src={companyInfo.logo} alt="Logo" className="w-8 h-8 rounded-lg object-contain bg-white border border-gray-100 shrink-0" />
            ) : (
              <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center shrink-0">
                <Home className="text-white h-5 w-5" />
              </div>
            )}
            <span className="text-xl font-bold text-gray-900 truncate" title={companyInfo?.name || "GESTIMMO"}>
              {companyInfo?.name || "GESTIMMO"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="md:hidden p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Use overflow-y-auto and styled scrollbar for a long menu */}
        <nav className="flex-1 px-4 space-y-1 mt-2 overflow-y-auto scrollbar-thin scrollbar-thumb-gray-200 scrollbar-track-transparent">
          {navItems.map((item) => {
            const isActive = pathname === item.href || (pathname.startsWith(item.href) && item.href !== "/app");
            return (
              <Link
                key={item.name}
                href={item.href}
                onClick={() => setIsOpen(false)}
                className={cn(
                  "flex items-center px-3 py-2 rounded-lg text-sm font-medium transition-colors",
                  isActive
                    ? "bg-primary-50 text-primary"
                    : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
                )}
              >
                <item.icon
                  className={cn(
                    "mr-3 flex-shrink-0 h-5 w-5",
                    isActive ? "text-primary" : "text-gray-400"
                  )}
                  aria-hidden="true"
                />
                <span className="flex-1">{item.name}</span>
                {item.name === "Notifications" && unreadNotifCount > 0 && (
                  <span className="bg-red-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full ml-auto">
                    {unreadNotifCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* User profile & logout footer */}
        <div className="p-4 pb-8 md:pb-4 border-t border-app-border mt-auto space-y-2 shrink-0">
          {isSuperAdminSession && (
            <Link
              href="/super-admin"
              onClick={() => {
                if (!getPortalSession("SUPER_ADMIN")) {
                  setPortalSession("SUPER_ADMIN", getSuperAdminCredentials(), "SUPER_ADMIN");
                }
              }}
              className="w-full flex items-center justify-center px-3 py-2 text-xs font-semibold text-white bg-gray-900 hover:bg-gray-800 rounded-xl transition-colors shadow-sm"
            >
              <ShieldCheck className="w-4 h-4 mr-1.5 text-primary" /> Console Super-Admin SaaS
            </Link>
          )}
          <div className="bg-gray-50 p-3 rounded-xl border border-app-border flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center text-xs shrink-0">
              {userInitials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-gray-900 truncate" title={userName}>{userName}</p>
              <p className="text-[11px] text-gray-500 truncate">{userRole}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center px-3 py-2.5 text-xs font-semibold text-red-600 bg-red-50/70 hover:bg-red-100 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 mr-2" /> Se déconnecter
          </button>
        </div>
      </div>

      {/* Mobile Overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-gray-900/50 z-30 md:hidden"
          onClick={() => setIsOpen(false)}
        />
      )}
    </>
  );
}
