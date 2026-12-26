import { redirect } from "next/navigation";
import { needsSetup } from "@/lib/setup";
import { SetupForm } from "./SetupForm";

export const dynamic = "force-dynamic";

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ own?: string }> }) {
  if (!(await needsSetup())) redirect("/login");
  return <SetupForm own={(await searchParams).own === "1"} />;
}
