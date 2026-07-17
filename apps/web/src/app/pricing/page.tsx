import Link from "next/link";
import { Check } from "lucide-react";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const plans = [
  {
    name: "Starter",
    price: "$29",
    features: ["10 hours/month", "5 projects", "Basic translation", "SRT export"],
  },
  {
    name: "Pro",
    price: "$79",
    popular: true,
    features: ["50 hours/month", "Unlimited projects", "Voice cloning", "All export formats", "Priority processing"],
  },
  {
    name: "Enterprise",
    price: "Custom",
    features: ["Unlimited hours", "SSO & RBAC", "Dedicated GPU", "SLA", "Custom integrations"],
  },
];

export default function PricingPage() {
  return (
    <div className="nest-bg min-h-screen">
      <SiteHeader />
      <div className="mx-auto max-w-5xl px-6 py-20 text-center lg:px-8">
        <p className="section-label">Pricing</p>
        <h1 className="mt-4 text-4xl font-bold text-white md:text-5xl">
          Simple, transparent pricing
        </h1>
        <p className="mt-4 text-[#888888]">Choose the plan that fits your creative workflow</p>

        <div className="mt-16 grid gap-8 md:grid-cols-3">
          {plans.map((plan) => (
            <Card
              key={plan.name}
              className={plan.popular ? "border-[#e0234e]/40 ring-1 ring-[#e0234e]/20" : ""}
            >
              <CardHeader>
                {plan.popular && (
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#e0234e]">
                    Most popular
                  </span>
                )}
                <CardTitle>{plan.name}</CardTitle>
                <p className="text-3xl font-bold text-white">
                  {plan.price}
                  {plan.price !== "Custom" && (
                    <span className="text-sm font-normal text-[#888888]">/mo</span>
                  )}
                </p>
              </CardHeader>
              <CardContent>
                <ul className="space-y-3 text-left">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-center gap-2 text-sm text-[#a3a3a3]">
                      <Check className="h-4 w-4 shrink-0 text-[#e0234e]" /> {f}
                    </li>
                  ))}
                </ul>
                <Link href="/register">
                  <Button className="mt-6 w-full" variant={plan.popular ? "default" : "secondary"}>
                    Get started
                  </Button>
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
