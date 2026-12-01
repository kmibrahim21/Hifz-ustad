import { HelpCircle } from 'lucide-react';
import { toBnDigits } from '../utils/bangla';

const STEPS = [
  {
    step: 1,
    title: 'সবক ও আয়াত বাছাই করুন',
    detail: 'সবক, সবক্বী বা মানযিল বেছে নিন এবং পারা, সূরা ও আয়াত নম্বর নির্ধারণ করুন।',
  },
  {
    step: 2,
    title: 'মাইক চেপে তিলাওয়াত করুন',
    detail: 'লাল "তিলাওয়াত শুরু করো" বাটনে চাপ দিয়ে স্পষ্ট কণ্ঠে তিলাওয়াত করুন, শেষে থামান।',
  },
  {
    step: 3,
    title: 'ভুল দেখুন ও সবক জমা দিন',
    detail: 'শব্দ-ভিত্তিক ফলাফল ও তাজবীদ দেখে "সবক জমা দাও" চাপুন; উস্তাদ ট্যাবে রিপোর্ট তৈরি হবে।',
  },
];

export function HelpGuide() {
  return (
    <section
      aria-labelledby="help-guide-heading"
      className="mt-6 sm:mt-8 bg-white rounded-2xl border border-[#DDE7E2] p-4 sm:p-6"
    >
      <div className="flex items-center gap-2 text-[#0B3D2E] mb-3.5 sm:mb-4">
        <HelpCircle className="w-5 h-5 text-[#B88A2E] shrink-0" />
        <h2 id="help-guide-heading" className="text-base sm:text-lg font-bold">
          কিভাবে ব্যবহার করবেন
        </h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4">
        {STEPS.map((item) => (
          <div
            key={item.step}
            className="flex items-start gap-3 p-3.5 rounded-xl bg-[#F7FAF8] border border-[#E5EFEA]"
          >
            <div className="w-8 h-8 rounded-full bg-[#0B3D2E] text-[#E8C56E] font-bold text-sm flex items-center justify-center shrink-0 tabular-nums">
              {toBnDigits(item.step)}
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#11261E]">{item.title}</h3>
              <p className="text-xs sm:text-sm text-[#476357] mt-1 leading-relaxed">
                {item.detail}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
