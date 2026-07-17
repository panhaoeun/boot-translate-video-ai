"use client";

import { useQuery } from "@tanstack/react-query";
import { CreditCard } from "lucide-react";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";

export default function BillingPage() {
  const { data: credits } = useQuery({
    queryKey: ["credits"],
    queryFn: () => api.get<{ balance: number }>("/api/v1/billing/credits"),
  });

  const { data: history } = useQuery({
    queryKey: ["credit-history"],
    queryFn: () =>
      api.get<{ id: string; amount: number; type: string; description: string | null }[]>(
        "/api/v1/billing/credits/history"
      ),
  });

  return (
    <DashboardLayout>
      <h1 className="text-3xl font-bold text-white">Billing & Credits</h1>

      <Card className="mt-8 max-w-md">
        <CardHeader>
          <CreditCard className="h-6 w-6 text-[#e0234e]" />
          <CardTitle>Credit Balance</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-4xl font-bold text-white">{credits?.balance ?? 0}</p>
          <p className="mt-1 text-sm text-[#888888]">credits available</p>
          <Button className="mt-4">Purchase Credits</Button>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle>Transaction History</CardTitle></CardHeader>
        <CardContent>
          {history?.length ? (
            <div className="space-y-2">
              {history.map((tx) => (
                <div key={tx.id} className="flex justify-between rounded-lg bg-[#141414] p-3">
                  <span className="text-sm text-[#ededed]">{tx.description || tx.type}</span>
                  <span className={tx.amount > 0 ? "text-green-400" : "text-red-400"}>
                    {tx.amount > 0 ? "+" : ""}{tx.amount}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[#888888]">No transactions yet</p>
          )}
        </CardContent>
      </Card>
    </DashboardLayout>
  );
}
