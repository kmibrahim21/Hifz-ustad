import { BookOpen, GraduationCap, Users } from 'lucide-react';

export type AppTab = 'student' | 'teacher';

interface HeaderProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  madrasaName: string;
  onMadrasaNameChange: (name: string) => void;
}

export function Header({
  activeTab,
  onTabChange,
  madrasaName,
  onMadrasaNameChange,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-[#0B3D2E] text-white border-b border-[#C99A3B]/45 shadow-sm">
      <div className="max-w-6xl mx-auto px-3.5 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {/* Brand + inline Madrasa name input */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className="w-9 h-9 rounded-xl bg-[#C99A3B]/20 border border-[#C99A3B]/50 flex items-center justify-center shrink-0 text-[#E8C56E]"
            aria-hidden="true"
          >
            <BookOpen className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-base sm:text-lg font-bold tracking-tight leading-tight text-white truncate">
              হিফজ এআই উস্তাদ
            </h1>
            <input
              type="text"
              value={madrasaName}
              onChange={(e) => onMadrasaNameChange(e.target.value)}
              placeholder="মাদ্রাসার নাম লিখুন..."
              aria-label="মাদ্রাসার নাম"
              className="w-full max-w-[260px] bg-transparent text-xs sm:text-[13px] text-[#E8D7A8] placeholder:text-emerald-200/60 border-b border-transparent hover:border-[#C99A3B]/40 focus:border-[#E8C56E] focus:outline-none py-0.5 truncate transition-colors"
            />
          </div>
        </div>

        {/* Two main tabs: Student & Teacher */}
        <nav
          aria-label="মোড নির্বাচন"
          className="flex items-center p-1 bg-[#072B20] rounded-xl border border-emerald-800/70 shrink-0"
        >
          <button
            type="button"
            onClick={() => onTabChange('student')}
            className={`min-h-[40px] px-3.5 sm:px-5 rounded-lg text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'student'
                ? 'bg-[#C99A3B] text-[#072B20] shadow-xs'
                : 'text-emerald-100 hover:text-white'
            }`}
          >
            <GraduationCap className="w-4 h-4 shrink-0" />
            <span>ছাত্র</span>
          </button>
          <button
            type="button"
            onClick={() => onTabChange('teacher')}
            className={`min-h-[40px] px-3.5 sm:px-5 rounded-lg text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              activeTab === 'teacher'
                ? 'bg-[#C99A3B] text-[#072B20] shadow-xs'
                : 'text-emerald-100 hover:text-white'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span>উস্তাদ</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
