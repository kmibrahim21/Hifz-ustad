import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkCheck,
  BookOpen,
  Building2,
  ChevronDown,
  Cloud,
  GraduationCap,
  Loader2,
  LogOut,
  Pencil,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import type { AccountType } from '../types/hifz';

export type AppTab = 'student' | 'khatam' | 'teacher';
export type CloudSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

export interface AuthUserSummary {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}

export interface HeaderNavItem {
  id: AppTab;
  label: string;
  mobileLabel: string;
  Icon: typeof GraduationCap;
}

export function getNavItemsForRole(
  isLoggedIn: boolean,
  accountType: AccountType | null,
): HeaderNavItem[] {
  if (isLoggedIn && accountType === 'personal') {
    return [
      { id: 'student', label: 'তিলাওয়াত যাচাই', mobileLabel: 'তিলাওয়াত', Icon: BookOpen },
      { id: 'khatam', label: 'আমার খতম', mobileLabel: 'খতম', Icon: BookmarkCheck },
    ];
  }
  if (isLoggedIn && accountType === 'madrasa') {
    return [
      { id: 'student', label: 'সবক যাচাই', mobileLabel: 'সবক যাচাই', Icon: GraduationCap },
      { id: 'teacher', label: 'উস্তাদ ড্যাশবোর্ড', mobileLabel: 'উস্তাদ', Icon: Users },
    ];
  }
  // Guest preview mode
  return [
    { id: 'student', label: 'তিলাওয়াত যাচাই', mobileLabel: 'তিলাওয়াত', Icon: BookOpen },
    { id: 'teacher', label: 'মাদ্রাসা ডেমো', mobileLabel: 'মাদ্রাসা ডেমো', Icon: Users },
  ];
}

interface HeaderProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  madrasaName: string;
  isFirebaseConfigured?: boolean;
  authUser?: AuthUserSummary | null;
  accountType?: AccountType | null;
  fullName?: string;
  institutionName?: string;
  authLoading?: boolean;
  syncStatus?: CloudSyncStatus;
  onOpenAuthModal?: () => void;
  onEditProfile?: () => void;
  onSwitchAccountType?: () => void;
  onManualSync?: () => void;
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

export function Header({
  activeTab,
  onTabChange,
  madrasaName,
  isFirebaseConfigured = false,
  authUser = null,
  accountType = null,
  fullName = '',
  institutionName = '',
  authLoading = false,
  syncStatus = 'idle',
  onOpenAuthModal,
  onEditProfile,
  onSwitchAccountType,
  onManualSync,
  onLogout,
}: HeaderProps) {
  const [profileOpen, setProfileOpen] = useState(false);
  const popoverContainerRef = useRef<HTMLDivElement | null>(null);

  const isLoggedIn = Boolean(authUser);
  const navItems = getNavItemsForRole(isLoggedIn, accountType);

  const resolvedName =
    fullName.trim() ||
    authUser?.displayName?.trim() ||
    authUser?.email?.split('@')[0] ||
    'ব্যবহারকারী';
  const shortName = resolvedName.split(/\s+/)[0] || resolvedName;
  const initialLetter = resolvedName.charAt(0).toUpperCase();
  const resolvedInstitution = institutionName.trim() || madrasaName.trim();

  const subtitleText = !isLoggedIn
    ? 'ফ্রি প্রিভিউ · কুরআন তিলাওয়াত যাচাই'
    : accountType === 'madrasa'
      ? resolvedInstitution || 'মাদ্রাসা / উস্তাদ প্যানেল'
      : `ব্যক্তিগত · ${resolvedName}`;

  useEffect(() => {
    if (!profileOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (
        popoverContainerRef.current &&
        target &&
        !popoverContainerRef.current.contains(target)
      ) {
        setProfileOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileOpen]);

  useEffect(() => {
    if (!isLoggedIn) {
      setProfileOpen(false);
    }
  }, [isLoggedIn]);

  return (
    <header className="sticky top-0 z-30 bg-[#0B3D2E] text-white border-b border-[#C99A3B]/45 shadow-sm">
      <div className="max-w-6xl mx-auto px-3.5 sm:px-6 h-15 sm:h-auto sm:py-3 flex items-center justify-between gap-2.5 sm:gap-4">
        {/* Clean Brand + Read-only Role Subtitle */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#C99A3B]/20 border border-[#C99A3B]/50 flex items-center justify-center shrink-0 text-[#E8C56E]"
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
            <p className="text-[11px] sm:text-[13px] text-[#E8D7A8] leading-tight truncate mt-0.5">
              {subtitleText}
            </p>
          </div>
        </div>

        {/* Desktop & Tablet 2-tab Role-Filtered Navigation */}
        <nav
          aria-label="মোড নির্বাচন"
          className="hidden md:flex items-center p-1 bg-[#072B20] rounded-xl border border-emerald-800/70 shrink-0"
        >
          {navItems.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[38px] px-4 rounded-lg text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer ${
                  active
                    ? 'bg-[#C99A3B] text-[#072B20] shadow-xs'
                    : 'text-emerald-100 hover:text-white hover:bg-white/5'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Optional Google Login / Account Profile Pill & Popover */}
        {isFirebaseConfigured && (
          <div ref={popoverContainerRef} className="relative shrink-0">
            {!authUser ? (
              <button
                type="button"
                onClick={onOpenAuthModal}
                disabled={authLoading}
                className="min-h-[38px] px-3 sm:px-3.5 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-60 border border-[#C99A3B]/50 text-white text-xs sm:text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-all duration-200"
              >
                {authLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E8C56E]" />
                ) : (
                  <GoogleIcon className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>গুগল লগইন</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setProfileOpen((v) => !v)}
                  aria-expanded={profileOpen}
                  aria-haspopup="dialog"
                  className="min-h-[38px] pl-1.5 pr-2.5 py-1 rounded-full bg-[#072B20] hover:bg-[#062219] border border-[#C99A3B]/45 text-white inline-flex items-center gap-2 transition-all duration-200 cursor-pointer"
                >
                  <div className="relative shrink-0">
                    {authUser.photoURL ? (
                      <img
                        src={authUser.photoURL}
                        alt={resolvedName}
                        referrerPolicy="no-referrer"
                        className="w-7 h-7 rounded-full object-cover border border-[#C99A3B]/70"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="w-7 h-7 rounded-full bg-[#C99A3B]/25 border border-[#C99A3B]/70 text-[#E8C56E] text-xs font-bold flex items-center justify-center"
                      >
                        {initialLetter}
                      </span>
                    )}
                    <span
                      aria-hidden="true"
                      className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#072B20] ${
                        syncStatus === 'syncing'
                          ? 'bg-[#E8C56E] animate-pulse'
                          : syncStatus === 'error'
                            ? 'bg-rose-400'
                            : 'bg-emerald-400'
                      }`}
                    />
                  </div>

                  <span className="text-xs font-semibold text-white max-w-[88px] sm:max-w-[130px] truncate">
                    {shortName}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[#E8D7A8] transition-transform duration-200 ${
                      profileOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {/* Account Profile Card Popover */}
                {profileOpen && (
                  <div
                    role="dialog"
                    aria-label="অ্যাকাউন্ট প্রোফাইল"
                    className="absolute right-0 mt-2 w-[calc(100vw-28px)] max-w-[320px] rounded-2xl bg-white text-[#11261E] border border-[#DCE7E1] shadow-2xl overflow-hidden z-50 animate-modal-enter"
                  >
                    {/* User Identity Header */}
                    <div className="p-4 bg-[#F7FAF8] border-b border-[#E5EFEA] flex items-start gap-3">
                      {authUser.photoURL ? (
                        <img
                          src={authUser.photoURL}
                          alt={resolvedName}
                          referrerPolicy="no-referrer"
                          className="w-11 h-11 rounded-full object-cover border-2 border-[#C99A3B]/60 shrink-0"
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="w-11 h-11 rounded-full bg-[#0B3D2E] text-[#E8C56E] text-base font-bold flex items-center justify-center shrink-0"
                        >
                          {initialLetter}
                        </span>
                      )}

                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-[#0B3D2E] truncate">
                          {resolvedName}
                        </p>
                        {authUser.email && (
                          <p className="text-[11px] text-[#556E63] truncate">
                            {authUser.email}
                          </p>
                        )}
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              accountType === 'madrasa'
                                ? 'bg-[#FCF6E6] text-[#7A5912] border-[#E7D5A3]'
                                : 'bg-[#EAF5EF] text-[#0B3D2E] border-[#C4DDD0]'
                            }`}
                          >
                            {accountType === 'madrasa' ? (
                              <>
                                <Building2 className="w-2.5 h-2.5" />
                                <span>মাদ্রাসা / উস্তাদ</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-2.5 h-2.5" />
                                <span>ব্যক্তিগত অ্যাকাউন্ট</span>
                              </>
                            )}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="p-3.5 space-y-2.5">
                      {accountType === 'madrasa' && (
                        <div className="p-2.5 rounded-xl bg-[#FAFBF9] border border-[#E5EFEA]">
                          <p className="text-[10px] font-semibold text-[#556E63]">
                            প্রতিষ্ঠানের নাম
                          </p>
                          <p className="text-xs font-bold text-[#0B3D2E] mt-0.5 break-words">
                            {resolvedInstitution || 'নির্ধারিত নয়'}
                          </p>
                        </div>
                      )}

                      {/* Cloud Sync Status Row */}
                      <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[#F4F8F5] border border-[#DCE7E1]">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B3D2E]">
                          {syncStatus === 'syncing' ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#B88A2E]" />
                              <span>সিঙ্ক হচ্ছে...</span>
                            </>
                          ) : syncStatus === 'error' ? (
                            <>
                              <AlertCircle className="w-3.5 h-3.5 text-[#C62828]" />
                              <span className="text-[#991B1B]">সিঙ্কে সমস্যা হয়েছে</span>
                            </>
                          ) : (
                            <>
                              <ShieldCheck className="w-3.5 h-3.5 text-[#15803D]" />
                              <span>ক্লাউডে সুরক্ষিত</span>
                            </>
                          )}
                        </span>

                        {onManualSync && (
                          <button
                            type="button"
                            onClick={() => onManualSync()}
                            disabled={syncStatus === 'syncing'}
                            className="text-[11px] font-semibold text-[#0B3D2E] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>সিঙ্ক</span>
                          </button>
                        )}
                      </div>

                      {/* Profile Actions */}
                      <div className="space-y-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setProfileOpen(false);
                            onEditProfile?.();
                          }}
                          className="w-full min-h-[38px] px-3 py-2 rounded-xl border border-[#D4E2DB] bg-white hover:bg-[#F4F8F5] text-[#0B3D2E] text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5 text-[#B88A2E]" />
                          <span>প্রোফাইল সম্পাদনা</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setProfileOpen(false);
                            onSwitchAccountType?.();
                          }}
                          className="w-full min-h-[38px] px-3 py-2 rounded-xl border border-[#D4E2DB] bg-white hover:bg-[#F4F8F5] text-[#476357] text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer text-left"
                        >
                          <Cloud className="w-3.5 h-3.5 text-[#0B3D2E] shrink-0" />
                          <span>
                            {accountType === 'madrasa'
                              ? 'অ্যাকাউন্টের ধরন বদলান (ব্যক্তিগত)'
                              : 'অ্যাকাউন্টের ধরন বদলান (মাদ্রাসা)'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setProfileOpen(false);
                            onLogout?.();
                          }}
                          className="w-full min-h-[38px] px-3 py-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>লগআউট</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </>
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
  isLoggedIn?: boolean;
  accountType?: AccountType | null;
}

export function MobileBottomNav({
  activeTab,
  onTabChange,
  isLoggedIn = false,
  accountType = null,
}: MobileBottomNavProps) {
  const navItems = getNavItemsForRole(isLoggedIn, accountType);

  return (
    <nav
      aria-label="মোবাইল নেভিগেশন"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#DDE7E2] shadow-[0_-4px_20px_rgba(11,61,46,0.08)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-2 h-[60px] max-w-md mx-auto px-3 gap-2">
        {navItems.map(({ id, mobileLabel, Icon }) => {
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
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl my-1 transition-all duration-200 cursor-pointer ${
                active
                  ? 'text-[#0B3D2E] bg-[#EEF5F1] shadow-2xs'
                  : 'text-[#556E63] hover:text-[#0B3D2E]'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 w-10 h-0.5 rounded-full bg-[#C99A3B]"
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
