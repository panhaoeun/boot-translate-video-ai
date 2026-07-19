"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface ProcessingStep {
  label: string;
  done: boolean;
}

interface ProcessingStatusProps {
  steps: ProcessingStep[];
}

export function ProcessingStatus({ steps }: ProcessingStatusProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-medium">Processing Status</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-2 text-sm">
          {steps.map((step) => (
            <div key={step.label} className="flex items-center gap-2">
              {step.done ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#e0234e]" />
              )}
              <span className={step.done ? "text-[#888888]" : "text-white/60"}>
                {step.label}
              </span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
