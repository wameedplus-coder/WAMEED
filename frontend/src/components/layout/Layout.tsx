
import {
  CSSProperties,
  ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  CalendarDays,
  LogIn,
  LogOut,
  Settings,
  ShieldCheck,
  MonitorSmartphone,
  Globe,
  Moon,
  Sun,
} from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { usePermissions } from "../../contexts/PermissionsContext";
import { useTheme } from "../../contexts/ThemeContext";
import BrandLogo from "../brand/BrandLogo";
import WameedAssistant from "../platform/WameedAssistant";
import GlobalSearch from "../platform/GlobalSearch";
import SectionTabs from "./SectionTabs";
import AlertsBell from "./AlertsBell";
import { visibleGroups, matchesPath } from "./workspaceNavigation";

const formatHeaderDate = (
  value: Date,
  language: string,
  calendar: string,
) =>
  new Intl.DateTimeFormat(language, {
    calendar,
    numberingSystem: "latn",
    day: "numeric",
    month: "long",
    year: "numeric",
    ...(calendar === "islamic-umalqura" ? { era: "short" as const } : {}),
    timeZone: "Asia/Riyadh",
  }).format(value);

export default function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const { language, setLanguage, tr } = useLanguage();
  const { theme, setTheme } = useTheme();
  const { can } = usePermissions();
  const navigate = useNavigate();
  const location = useLocation();

  const headerRef = useRef<HTMLElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const accountMenuId = useId();

  const [headerHeight, setHeaderHeight] = useState(69);
  const [accountOpen, setAccountOpen] = useState(false);
  const [headerNow, setHeaderNow] = useState(() => new Date());

  useEffect(() => {
    if (location.pathname !== "/") return;

    const timer = window.setInterval(() => setHeaderNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, [location.pathname]);

  const headerHour = Number(
    new Intl.DateTimeFormat("en", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: "Asia/Riyadh",
    }).format(headerNow),
  );

  const headerGreeting =
    headerHour >= 5 && headerHour < 12 ? "Good morning," : "Good evening,";

  const headerWeekday = new Intl.DateTimeFormat(language, {
    weekday: "long",
    timeZone: "Asia/Riyadh",
  }).format(headerNow);

  const items = visibleGroups((resource) =>
    user?.role === "super_admin" ? true : can(resource),
  );

  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;

    const measure = () =>
      setHeaderHeight(header.getBoundingClientRect().height);

    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(header);

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setAccountOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!accountOpen) return;

    const outside = (event: PointerEvent) => {
      if (!accountRef.current?.contains(event.target as Node)) {
        setAccountOpen(false);
      }
    };

    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAccountOpen(false);
        accountTriggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);

    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [accountOpen]);

  const signOut = () => {
    setAccountOpen(false);
    logout();
    navigate("/login");
  };

  return (
    <div
      className={`app-shell min-h-screen font-sans ${
        user ? "app-shell-authenticated" : ""
      }`}
      style={{ "--app-header-height": `${headerHeight}px` } as CSSProperties}
      dir={language === "ar" ? "rtl" : "ltr"}
    >
      <a href="#main-content" className="skip-link">
        {tr("Skip to content")}
      </a>

      <header
        ref={headerRef}
        className="app-topbar sticky top-0 z-50 flex flex-wrap items-center gap-3 border-b px-3 py-3 sm:px-6"
      >
        <Link
          to="/"
          className="flex shrink-0 items-center gap-2"
          aria-label={language === "ar" ? "وميض — الرئيسية" : "WAMEED — Home"}
        >
          <BrandLogo />
        </Link>

        {user && location.pathname === "/" && (
          <div className="flex min-w-0 flex-1 basis-[220px] flex-col justify-center gap-0.5 py-0.5">
            <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm font-bold leading-6 sm:text-base">
              <span className="text-[var(--brand-primary)]">{tr(headerGreeting)}</span>
              <bdi className="font-black text-[var(--wameed-text)]">
                {user.full_name || user.username || tr("there")}
              </bdi>
            </p>
            <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11px] font-semibold leading-5 text-[var(--brand-muted)] sm:text-xs">
              <span className="inline-flex items-center gap-1 text-[var(--brand-primary)]">
                <CalendarDays className="h-3.5 w-3.5 text-[var(--brand-highlight)]" aria-hidden="true" />
                {headerWeekday}
              </span>
              <span aria-hidden="true">·</span>
              <span>{formatHeaderDate(headerNow, language, "islamic-umalqura")}</span>
              <span aria-hidden="true">·</span>
              <span>{formatHeaderDate(headerNow, language, "gregory")}</span>
            </div>
          </div>
        )}

        <div className="ms-auto flex shrink-0 items-center gap-2">
          {user && <GlobalSearch />}
          {user && can("dashboard") && <AlertsBell />}

          {user ? (
            <div className="relative" ref={accountRef}>
              <button
                ref={accountTriggerRef}
                type="button"
                onClick={() => setAccountOpen((current) => !current)}
                className="header-account-trigger btn flex h-11 w-11 items-center justify-center rounded-full p-0"
                aria-label={`${tr("Account")}: ${user.full_name || user.username}`}
                aria-haspopup="true"
                aria-expanded={accountOpen}
                aria-controls={accountOpen ? accountMenuId : undefined}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--brand-nav)] text-sm font-bold text-white">
                  {(user.full_name || user.username).slice(0, 1).toUpperCase()}
                </span>


              </button>

              {accountOpen && (
                <div
                  id={accountMenuId}
                  className="panel absolute end-0 top-full z-[60] mt-2 w-72 max-w-[calc(100vw-2rem)] overflow-visible rounded-2xl border border-[var(--wameed-border)] p-3 shadow-xl"
                  dir={language === "ar" ? "rtl" : "ltr"}
                >
                  <div className="flex items-center gap-3 border-b border-[var(--wameed-border)] px-2 pb-3">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--brand-nav)] text-lg font-bold text-white">
                      {(user.full_name || user.username)
                        .slice(0, 1)
                        .toUpperCase()}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">
                        {user.full_name || user.username}
                      </p>
                      <p className="truncate text-xs muted" dir="ltr">
                        {user.email}
                      </p>
                      <p className="mt-1 text-xs muted">
                        {tr(user.role)}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2 border-b border-[var(--wameed-border)] py-3">
                    <button
                      type="button"
                      onClick={() => setLanguage(language === "ar" ? "en" : "ar")}
                      className="flex min-h-11 w-full items-center justify-between rounded-xl px-3 text-sm font-medium transition-colors hover:bg-[var(--brand-soft)]"
                    >
                      <span className="flex items-center gap-3">
                        <Globe size={18} />
                        {language === "ar" ? "اللغة" : "Language"}
                      </span>
                      <span className="font-bold text-[var(--brand-primary)]">
                        {language === "ar" ? "English" : "عربي"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setTheme(theme === "light" ? "dark" : "light")}
                      className="flex min-h-11 w-full items-center justify-between rounded-xl px-3 text-sm font-medium transition-colors hover:bg-[var(--brand-soft)]"
                    >
                      <span className="flex items-center gap-3">
                        {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
                        {language === "ar" ? "المظهر" : "Appearance"}
                      </span>
                      <span className="font-bold text-[var(--brand-primary)]">
                        {language === "ar"
                          ? (theme === "light" ? "داكن" : "فاتح")
                          : (theme === "light" ? "Dark" : "Light")}
                      </span>
                    </button>
                  </div>

                  <div className="space-y-1 py-2">
                    <Link
                      to="/sessions"
                      onClick={() => setAccountOpen(false)}
                      className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors hover:bg-[var(--brand-soft)]"
                    >
                      <MonitorSmartphone size={18} />
                      {tr("Devices and sessions")}
                    </Link>

                    <Link
                      to="/settings"
                      onClick={() => setAccountOpen(false)}
                      className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors hover:bg-[var(--brand-soft)]"
                    >
                      <Settings size={18} />
                      {tr("Account settings")}
                    </Link>

                    {user.role === "super_admin" && (
                      <Link
                        to="/developer"
                        onClick={() => setAccountOpen(false)}
                        className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors hover:bg-[var(--brand-soft)]"
                      >
                        <ShieldCheck size={18} />
                        {tr("Developer console")}
                      </Link>
                    )}
                  </div>

                  <div className="border-t border-[var(--wameed-border)] pt-2">
                    <button
                      type="button"
                      onClick={signOut}
                      className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-bold text-red-600 transition-colors hover:bg-red-500/10"
                    >
                      <LogOut size={18} />
                      {tr("Sign out")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <Link to="/login" className="btn btn-primary">
              <LogIn size={18} />
              <span className="hidden sm:inline">{tr("Sign in")}</span>
            </Link>
          )}
        </div>
      </header>

      {user && (
        <nav
          aria-label={tr("Main navigation")}
          className="workspace-main-nav no-print sticky z-40 border-b border-[var(--wameed-border)] bg-[var(--wameed-surface)] px-3 py-2 sm:px-6"
          style={{ top: "var(--app-header-height, 69px)" }}
        >
          <div className="mx-auto flex max-w-full items-center gap-2 overflow-x-auto">
            {items.map(({ id, label, icon: Icon, matches, tabs }) => {
              const active = matches.some((prefix) =>
                matchesPath(location.pathname, prefix),
              );

              return (
                <Link
                  key={id}
                  to={tabs[0].path}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
                    active
                      ? "workspace-tab-active"
                      : "muted hover:bg-[var(--brand-soft)]"
                  }`}
                >
                  <Icon size={18} aria-hidden="true" />
                  {tr(label)}
                </Link>
              );
            })}
          </div>
        </nav>
      )}

      <div className="app-workspace min-w-0">
        <main
          id="main-content"
          tabIndex={-1}
          className="app-main min-w-0 flex-1 p-4 sm:p-6 lg:p-8"
        >
          {user && <SectionTabs />}
          {children}
        </main>
      </div>

      <WameedAssistant />
    </div>
  );
}
