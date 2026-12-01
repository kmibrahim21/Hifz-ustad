import {
  AlertCircle,
  BookmarkCheck,
  BookOpen,
  Check,
  Cloud,
  GraduationCap,
  Loader2,
  LogOut,
  Users,
} from 'lucide-react';

export type AppTab = 'student' | 'khatam' | 'teacher';
export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

export interface AuthUserSummary {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}

interface HeaderProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  madrasaName: string;
  onMadrasaNameChange: (name: string) => void;
  isFirebaseConfigured?: boolean;
  authUser?: AuthUserSummary | null;
  authLoading?: boolean;
  syncStatus?: CloudSyncStatus;
  onGoogleLogin?: () => void;
  onLogout?: () => void;
}

function GoogleIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.24 1.25-.96 2.31-2.04 3.02l3.3 2.56c1.92-1.77 3.04-4.38 3.04-7.48 0-.72-.06-1.41-.19-2.08H12z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.7 0 4.96-.9 6.62-2.42l-3.3-2.56c-.91.61-2.08.98-3.32.98-2.55 0-4.71-1.72-5.48-4.04H3.1v2.64A9.99 9.99 0 0 0 12 22z"
      />
      <path
        fill="#4A90E2"
        d="M6.52 13.96A5.98 5.98 0 0 1 6.2 12c0-.68.12-1.34.32-1.96V7.4H3.1A9.99 9.99 0 0 0 2 12c0 1.61.39 3.13 1.1 4.6l3.42-2.64z"
      />
      <path
        fill="#FBBC05"
        d="M12 6c1.47 0 2.79.5 3.83 1.5l2.87-2.87C16.95 2.99 14.7 2 12 2A9.99 9.99 0 0 0 3.1 7.4l3.42 2.64C7.29 7.72 9.45 6 12 6z"
      />
    </svg>
  );
}

const NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  mobileLabel: string;
  Icon: typeof GraduationCap;
}> = [
  { id: 'student', label: 'ছাত্র', mobileLabel: 'ছাত্র', Icon: GraduationCap },
  { id: 'khatam', label: 'ব্যক্তিগত খতম', mobileLabel: 'খতম', Icon: BookmarkCheck },
  { id: 'teacher', label: 'উস্তাদ', mobileLabel: 'উস্তাদ', Icon: Users },
];

export function Header({
  activeTab,
  onTabChange,
  madrasaName,
  onMadrasaNameChange,
  isFirebaseConfigured = false,
  authUser = null,
  authLoading = false,
  syncStatus = 'idle',
  onGoogleLogin,
  onLogout,
}: HeaderProps) {
  const firstName =
    authUser?.displayName?.trim().split(/\s+/)[0] ||
    authUser?.email?.split('@')[0] ||
    'ইউজার';
  const initialLetter = firstName.charAt(0).toUpperCase();

  return (
    <header className="sticky top-0 z-30 bg-[#0B3D2E] text-white border-b border-[#C99A3B]/45 shadow-sm">
      <div className="max-w-6xl mx-auto px-3.5 sm:px-6 h-14 sm:h-auto sm:py-2.5 flex items-center justify-between gap-2 sm:gap-4">
        {/* Brand + inline Madrasa name or Personal Khatam subtitle */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className="w-9 h-9 rounded-xl bg-[#C99A3B]/20 border border-[#C99A3B]/50 flex items-center justify-center shrink-0 text-[#E8C56E]"
            aria-hidden="true"
          >
            <BookOpen className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-1.5 min-w-0">
              <h1 className="text-[15px] sm:text-lg font-bold tracking-tight leading-tight text-white truncate">
                হিফজ এআই উস্তাদ
              </h1>
              <span className="hidden sm:inline text-[11px] text-[#E8D7A8]/85 whitespace-nowrap shrink-0">
                by{' '}
                <a
                  href="https://tech.deenora.app"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#E8D7A8]/85 hover:text-[#E8C56E] transition-colors"
                >
                  Deenora Tech
                </a>
              </span>
            </div>
            {activeTab === 'khatam' ? (
              <p className="text-[11px] sm:text-[13px] text-[#E8D7A8] leading-tight truncate">
                ব্যক্তিগত কুরআন খতম ও দৈনিক লক্ষ্য
              </p>
            ) : (
              <input
                type="text"
                value={madrasaName}
                onChange={(e) => onMadrasaNameChange(e.target.value)}
                placeholder="মাদ্রাসার নাম লিখুন..."
                aria-label="মাদ্রাসার নাম"
                className="w-full max-w-[240px] bg-transparent text-[11px] sm:text-[13px] text-[#E8D7A8] placeholder:text-emerald-200/60 border-b border-transparent hover:border-[#C99A3B]/40 focus:border-[#E8C56E] focus:outline-none py-0.5 truncate transition-colors"
              />
            )}
          </div>
        </div>

        {/* Desktop & Tablet inline tabs */}
        <nav
          aria-label="মোড নির্বাচন"
          className="hidden md:flex items-center p-1 bg-[#072B20] rounded-xl border border-emerald-800/70 shrink-0"
        >
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[38px] px-3.5 rounded-lg text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#C99A3B] text-[#072B20] shadow-xs'
                    : 'text-emerald-100 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Optional Google Login / Cloud Sync Status */}
        {isFirebaseConfigured && (
          <div className="shrink-0 flex items-center gap-1.5">
            {!authUser ? (
              <button
                type="button"
                onClick={onGoogleLogin}
                disabled={authLoading}
                className="min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-60 border border-[#C99A3B]/45 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                {authLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E8C56E]" />
                ) : (
                  <GoogleIcon className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>গুগল লগইন</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-xl bg-[#072B20] border border-emerald-800/80">
                {authUser.photoURL ? (
                  <img
                    src={authUser.photoURL}
                    alt={firstName}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full object-cover border border-[#C99A3B]/60 shrink-0"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="w-6 h-6 rounded-full bg-[#C99A3B]/25 border border-[#C99A3B]/60 text-[#E8C56E] text-[11px] font-bold flex items-center justify-center shrink-0"
                  >
                    {initialLetter}
                  </span>
                )}

                <div className="hidden sm:flex flex-col leading-none pr-1 max-w-[115px]">
                  <span className="text-xs font-semibold text-white truncate">
                    {firstName}
                  </span>
                  <span className="text-[10px] text-[#E8D7A8]/90 inline-flex items-center gap-1 mt-0.5 whitespace-nowrap">
                    {syncStatus === 'syncing' ? (
                      <>
                        <Loader2 className="w-2.5 h-2.5 animate-spin text-[#E8C56E]" />
                        <span>সিঙ্ক হচ্ছে...</span>
                      </>
                    ) : syncStatus === 'error' ? (
                      <>
                        <AlertCircle className="w-2.5 h-2.5 text-rose-300" />
                        <span className="text-rose-200">সিঙ্ক ব্যর্থ</span>
                      </>
                    ) : (
                      <>
                        <Cloud className="w-2.5 h-2.5 text-emerald-300" />
                        <span>সিঙ্ক হয়েছে</span>
                      </>
                    )}
                  </span>
                </div>

                {/* Mobile compact sync dot */}
                <span
                  className="sm:hidden inline-flex items-center text-[10px] text-[#E8D7A8]"
                  title={
                    syncStatus === 'syncing'
                      ? 'সিঙ্ক হচ্ছে...'
                      : syncStatus === 'error'
                        ? 'সিঙ্ক ব্যর্থ'
                        : 'সিঙ্ক হয়েছে'
                  }
                >
                  {syncStatus === 'syncing' ? (
                    <Loader2 className="w-3 h-3 animate-spin text-[#E8C56E]" />
                  ) : syncStatus === 'error' ? (
                    <AlertCircle className="w-3 h-3 text-rose-300" />
                  ) : (
                    <Check className="w-3 h-3 text-emerald-300" />
                  )}
                </span>

                <button
                  type="button"
                  onClick={onLogout}
                  title="লগআউট"
                  aria-label="লগআউট"
                  className="min-h-[28px] px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[#E8D7A8] hover:text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <LogOut className="w-3 h-3 shrink-0" />
                  <span className="hidden sm:inline">লগআউট</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}

interface MobileBottomNavProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
}

export function MobileBottomNav({ activeTab, onTabChange }: MobileBottomNavProps) {
  return (
    <nav
      aria-label="মোবাইল নেভিগেশন"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#DDE7E2] shadow-[0_-4px_20px_rgba(11,61,46,0.08)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-3 h-[58px] max-w-md mx-auto px-2">
        {NAV_ITEMS.map(({ id, mobileLabel, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                onTabChange(id);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl my-1 transition-colors cursor-pointer ${
                active
                  ? 'text-[#0B3D2E] bg-[#EEF5F1]'
                  : 'text-[#556E63] hover:text-[#0B3D2E]'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 w-8 h-0.5 rounded-full bg-[#C99A3B]"
                />
              )}
              <Icon className={`w-5 h-5 shrink-0 ${active ? 'text-[#0B3D2E]' : ''}`} />
              <span
                className={`text-[11px] leading-tight whitespace-nowrap ${
                  active ? 'font-bold text-[#0B3D2E]' : 'font-medium'
                }`}
              >
                {mobileLabel}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

