import { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import type { AccountType } from '../types/hifz';

export type AuthModalStep = 'role-select' | 'onboarding' | 'edit-profile';

interface AuthRoleModalProps {
  open: boolean;
  step: AuthModalStep;
  initialRole: AccountType;
  initialFullName: string;
  initialInstitutionName: string;
  promptMessage?: string | null;
  authLoading?: boolean;
  savingProfile?: boolean;
  errorText?: string | null;
  onClose: () => void;
  onSelectRoleAndLogin: (role: AccountType) => void;
  onSaveProfile: (data: {
    accountType: AccountType;
    fullName: string;
    institutionName: string;
  }) => void;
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

export function AuthRoleModal({
  open,
  step,
  initialRole,
  initialFullName,
  initialInstitutionName,
  promptMessage = null,
  authLoading = false,
  savingProfile = false,
  errorText = null,
  onClose,
  onSelectRoleAndLogin,
  onSaveProfile,
}: AuthRoleModalProps) {
  const [role, setRole] = useState<AccountType>(initialRole);
  const [fullName, setFullName] = useState<string>(initialFullName);
  const [institutionName, setInstitutionName] = useState<string>(initialInstitutionName);
  const [pendingLoginRole, setPendingLoginRole] = useState<AccountType | null>(null);
  const [validationError, setValidationError] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    setRole(initialRole);
    setFullName(initialFullName);
    setInstitutionName(initialInstitutionName);
    setPendingLoginRole(null);
    setValidationError('');
  }, [open, step, initialRole, initialFullName, initialInstitutionName]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !authLoading && !savingProfile) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, authLoading, savingProfile, onClose]);

  if (!open) return null;

  const handleSubmitProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanFullName = fullName.trim();
    const cleanInstitution = institutionName.trim();

    if (role === 'madrasa' && !cleanInstitution) {
      setValidationError('মাদ্রাসা বা প্রতিষ্ঠানের নাম লিখুন।');
      return;
    }
    if (!cleanFullName) {
      setValidationError(role === 'madrasa' ? 'উস্তাদের নাম লিখুন।' : 'আপনার নাম লিখুন।');
      return;
    }

    setValidationError('');
    onSaveProfile({
      accountType: role,
      fullName: cleanFullName,
      institutionName: role === 'madrasa' ? cleanInstitution : '',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3.5 sm:p-5 bg-[#072B20]/60 backdrop-blur-xs transition-opacity duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-role-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !authLoading && !savingProfile) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white border border-[#DCE7E1] shadow-2xl overflow-hidden animate-modal-enter">
        {/* Top Emerald Banner */}
        <div className="bg-[#0B3D2E] text-white px-4 sm:px-6 py-4 border-b border-[#C99A3B]/45 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[#E8C56E] inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>নিরাপদ Google অ্যাকাউন্ট ও ক্লাউড সিঙ্ক</span>
            </p>
            <h2
              id="auth-role-modal-title"
              className="text-base sm:text-xl font-bold text-white mt-0.5"
            >
              {step === 'role-select'
                ? 'আপনার ব্যবহারের ধরন বেছে নিন'
                : step === 'onboarding'
                  ? 'প্রোফাইল সম্পন্ন করুন (১ ধাপ)'
                  : 'প্রোফাইল তথ্য সম্পাদনা'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={authLoading || savingProfile}
            aria-label="বন্ধ করুন"
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-4">
          {promptMessage && (
            <div className="p-3 rounded-xl bg-[#FCF6E6] border border-[#EAD59B] text-xs sm:text-sm font-medium text-[#7A5912]">
              {promptMessage}
            </div>
          )}

          {errorText && (
            <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs sm:text-sm font-medium text-[#991B1B]">
              {errorText}
            </div>
          )}

          {step === 'role-select' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Personal User Card */}
                <div className="rounded-2xl border border-[#DCE7E1] bg-[#FAFBF9] hover:border-[#0B3D2E]/40 p-4 flex flex-col justify-between gap-4 transition-all duration-200">
                  <div className="space-y-2">
                    <div className="w-10 h-10 rounded-xl bg-[#E9F3EE] border border-[#CBE0D5] text-[#0B3D2E] flex items-center justify-center">
                      <UserCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-[#0B3D2E]">
                        ব্যক্তিগত ব্যবহারকারী
                      </h3>
                      <p className="text-xs text-[#4C665B] mt-1 leading-relaxed">
                        নিজের কুরআন তিলাওয়াত যাচাই, হিফজ অনুশীলন ও ব্যক্তিগত খতম ট্র্যাক করুন
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={() => {
                      setPendingLoginRole('personal');
                      onSelectRoleAndLogin('personal');
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all duration-200 cursor-pointer shadow-xs"
                  >
                    {authLoading && pendingLoginRole === 'personal' ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#E8C56E]" />
                    ) : (
                      <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center shrink-0">
                        <GoogleIcon className="w-3.5 h-3.5" />
                      </span>
                    )}
                    <span>ব্যক্তিগত হিসেবে Google লগইন</span>
                  </button>
                </div>

                {/* Madrasa / Ustad Card */}
                <div className="rounded-2xl border border-[#E7D8B1] bg-[#FCF9F0] hover:border-[#C99A3B] p-4 flex flex-col justify-between gap-4 transition-all duration-200">
                  <div className="space-y-2">
                    <div className="w-10 h-10 rounded-xl bg-[#F7ECCD] border border-[#E4CA89] text-[#7A5912] flex items-center justify-center">
                      <Building2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-[#0B3D2E]">
                        মাদ্রাসা / উস্তাদ
                      </h3>
                      <p className="text-xs text-[#4C665B] mt-1 leading-relaxed">
                        প্রতিষ্ঠানের নামসহ ছাত্র তালিকা, দৈনিক সবক-সবক্বী-মানযিল ও অভিভাবকের রিপোর্ট পরিচালনা করুন
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={() => {
                      setPendingLoginRole('madrasa');
                      onSelectRoleAndLogin('madrasa');
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#C99A3B] hover:bg-[#B88A2E] disabled:opacity-60 text-[#072B20] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-all duration-200 cursor-pointer shadow-xs"
                  >
                    {authLoading && pendingLoginRole === 'madrasa' ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#072B20]" />
                    ) : (
                      <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center shrink-0">
                        <GoogleIcon className="w-3.5 h-3.5" />
                      </span>
                    )}
                    <span>মাদ্রাসা / উস্তাদ হিসেবে Google লগইন</span>
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-[#556E63] text-center">
                লগইন ছাড়াও আপনি সাধারণ তিলাওয়াত যাচাই প্রিভিউ ব্যবহার করতে পারবেন।
              </p>
            </>
          ) : (
            <form onSubmit={handleSubmitProfile} className="space-y-4">
              {/* Role switcher inside onboarding/edit */}
              <div>
                <p className="text-xs font-semibold text-[#476357] mb-1.5">
                  অ্যাকাউন্টের ধরন
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRole('personal');
                      setValidationError('');
                    }}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-all duration-200 cursor-pointer ${
                      role === 'personal'
                        ? 'bg-[#0B3D2E] text-white border-[#0B3D2E] shadow-xs'
                        : 'bg-[#F7FAF8] text-[#17352A] border-[#CAD9D1] hover:bg-[#EDF4F0]'
                    }`}
                  >
                    <UserCheck className="w-4 h-4 shrink-0" />
                    <span>ব্যক্তিগত</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRole('madrasa');
                      setValidationError('');
                    }}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-all duration-200 cursor-pointer ${
                      role === 'madrasa'
                        ? 'bg-[#0B3D2E] text-white border-[#0B3D2E] shadow-xs'
                        : 'bg-[#F7FAF8] text-[#17352A] border-[#CAD9D1] hover:bg-[#EDF4F0]'
                    }`}
                  >
                    <Building2 className="w-4 h-4 shrink-0" />
                    <span>মাদ্রাসা / উস্তাদ</span>
                  </button>
                </div>
              </div>

              {role === 'personal' ? (
                <div>
                  <label
                    htmlFor="onboard-full-name"
                    className="block text-xs font-semibold text-[#476357] mb-1.5"
                  >
                    আপনার নাম *
                  </label>
                  <input
                    id="onboard-full-name"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="আপনার পূর্ণ নাম লিখুন"
                    autoFocus
                    className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F7FAF8] border border-[#CAD9D1] text-sm sm:text-base text-[#11261E] focus:outline-none focus:border-[#0B3D2E] focus:ring-2 focus:ring-[#0B3D2E]/15"
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="onboard-institution-name"
                      className="block text-xs font-semibold text-[#476357] mb-1.5"
                    >
                      মাদ্রাসা / প্রতিষ্ঠানের নাম *
                    </label>
                    <input
                      id="onboard-institution-name"
                      type="text"
                      value={institutionName}
                      onChange={(e) => setInstitutionName(e.target.value)}
                      placeholder="যেমন: দারুল উলূম হিফজ মাদ্রাসা"
                      autoFocus
                      className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F7FAF8] border border-[#CAD9D1] text-sm sm:text-base text-[#11261E] focus:outline-none focus:border-[#0B3D2E] focus:ring-2 focus:ring-[#0B3D2E]/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="onboard-ustad-name"
                      className="block text-xs font-semibold text-[#476357] mb-1.5"
                    >
                      উস্তাদের নাম *
                    </label>
                    <input
                      id="onboard-ustad-name"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="যেমন: হাফেজ মাওলানা মাহমুদুল হাসান"
                      className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F7FAF8] border border-[#CAD9D1] text-sm sm:text-base text-[#11261E] focus:outline-none focus:border-[#0B3D2E] focus:ring-2 focus:ring-[#0B3D2E]/15"
                    />
                  </div>
                </div>
              )}

              {validationError && (
                <p className="text-xs font-semibold text-[#C62828]">{validationError}</p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-1">
                {step === 'edit-profile' && (
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={savingProfile}
                    className="min-h-[44px] px-4 rounded-xl border border-[#CAD9D1] bg-white hover:bg-[#F7FAF8] text-xs sm:text-sm font-semibold text-[#476357] cursor-pointer"
                  >
                    বাতিল
                  </button>
                )}

                <button
                  type="submit"
                  disabled={savingProfile}
                  className="flex-1 sm:flex-none min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0B3D2E] hover:bg-[#093024] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-all duration-200 shadow-xs"
                >
                  {savingProfile ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#E8C56E]" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-[#E8C56E]" />
                  )}
                  <span>
                    {step === 'edit-profile'
                      ? 'প্রোফাইল সংরক্ষণ করুন'
                      : role === 'madrasa'
                        ? 'প্রতিষ্ঠান সংরক্ষণ ও শুরু করুন'
                        : 'অ্যাকাউন্ট সংরক্ষণ ও শুরু করুন'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
