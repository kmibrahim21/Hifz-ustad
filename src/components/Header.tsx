import { BookmarkCheck, BookOpen, GraduationCap, Users } from 'lucide-react';

export type AppTab = 'student' | 'khatam' | 'teacher';

interface HeaderProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  madrasaName: string;
  onMadrasaNameChange: (name: string) => void;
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
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-[#0B3D2E] text-white border-b border-[#C99A3B]/45 shadow-sm">
      <div className="max-w-6xl mx-auto px-3.5 sm:px-6 h-14 sm:h-auto sm:py-2.5 flex items-center justify-between gap-3 sm:gap-6">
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
              <span className="text-[11px] text-[#E8D7A8]/85 whitespace-nowrap shrink-0">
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
                className="w-full max-w-[260px] bg-transparent text-[11px] sm:text-[13px] text-[#E8D7A8] placeholder:text-emerald-200/60 border-b border-transparent hover:border-[#C99A3B]/40 focus:border-[#E8C56E] focus:outline-none py-0.5 truncate transition-colors"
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
                className={`min-h-[40px] px-4 rounded-lg text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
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

