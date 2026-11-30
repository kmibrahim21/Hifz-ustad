import { useCallback, useState } from 'react';
import { Header, type AppTab } from './components/Header';
import { HelpGuide } from './components/HelpGuide';
import { StudentView, type PracticePreset } from './components/StudentView';
import { TeacherView } from './components/TeacherView';
import {
  loadActiveStudentId,
  loadSabakRecords,
  loadSettings,
  loadStudents,
  saveActiveStudentId,
  saveSabakRecords,
  saveSettings,
  saveStudents,
} from './services/storageService';
import type { MadrasaSettings, SabakRecord, Student } from './types/hifz';

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('student');
  const [students, setStudents] = useState<Student[]>(() => loadStudents());
  const [records, setRecords] = useState<SabakRecord[]>(() => loadSabakRecords());
  const [settings, setSettings] = useState<MadrasaSettings>(() => loadSettings());
  const [activeStudentId, setActiveStudentId] = useState<string>(() =>
    loadActiveStudentId(loadStudents()),
  );
  const [practicePreset, setPracticePreset] = useState<PracticePreset | null>(null);

  const handleSelectStudent = useCallback((id: string) => {
    setActiveStudentId(id);
    saveActiveStudentId(id);
  }, []);

  const handleSaveRecord = useCallback((record: SabakRecord) => {
    setRecords((prev) => {
      const next = [record, ...prev];
      saveSabakRecords(next);
      return next;
    });
  }, []);

  const handleAddStudent = useCallback((data: Omit<Student, 'id' | 'createdAt'>) => {
    const created: Student = {
      ...data,
      id: `st-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setStudents((prev) => {
      const next = [...prev, created];
      saveStudents(next);
      return next;
    });
  }, []);

  const handleUpdateStudent = useCallback((updated: Student) => {
    setStudents((prev) => {
      const next = prev.map((s) => (s.id === updated.id ? updated : s));
      saveStudents(next);
      return next;
    });
  }, []);

  const handleUpdateSettings = useCallback((next: MadrasaSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const handleMadrasaNameChange = useCallback((madrasaName: string) => {
    setSettings((prev) => {
      const next = { ...prev, madrasaName };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleStartPractice = useCallback((preset: PracticePreset) => {
    setPracticePreset(preset);
    setActiveTab('student');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleConsumePreset = useCallback(() => {
    setPracticePreset(null);
  }, []);

  return (
    <div className="min-h-dvh flex flex-col bg-[#FAFBF9] text-[#11261E]">
      <Header
        activeTab={activeTab}
        onTabChange={setActiveTab}
        madrasaName={settings.madrasaName}
        onMadrasaNameChange={handleMadrasaNameChange}
      />

      <main className="flex-1 w-full max-w-6xl mx-auto px-3.5 sm:px-6 py-5 sm:py-6">
        {activeTab === 'student' ? (
          <StudentView
            students={students}
            activeStudentId={activeStudentId}
            onSelectStudent={handleSelectStudent}
            records={records}
            onSaveRecord={handleSaveRecord}
            practicePreset={practicePreset}
            onConsumePreset={handleConsumePreset}
          />
        ) : (
          <TeacherView
            students={students}
            records={records}
            settings={settings}
            onAddStudent={handleAddStudent}
            onUpdateStudent={handleUpdateStudent}
            onUpdateSettings={handleUpdateSettings}
            onStartPractice={handleStartPractice}
          />
        )}

        <HelpGuide />
      </main>

      <footer className="border-t border-[#E5EFEA] py-4 px-4 text-center text-xs text-[#556E63]">
        <span>হিফজ এআই উস্তাদ</span>
        <span aria-hidden="true"> · </span>
        <span>সম্পূর্ণ ফ্রি ও অফলাইন-বান্ধব</span>
        {settings.madrasaName.trim() && (
          <>
            <span aria-hidden="true"> · </span>
            <span>{settings.madrasaName.trim()}</span>
          </>
        )}
      </footer>
    </div>
  );
}
