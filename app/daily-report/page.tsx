"use client";

import { DailyCashReport } from "@/components/daily-cash-report";
import { TopNav } from "@/components/top-nav";

export default function DailyReportPage() {
  return (
    <div className="min-h-screen bg-background">
      <div className="no-print">
        <TopNav activePath="/daily-report" />
      </div>
      <DailyCashReport />
    </div>
  );
}
