import { redirect } from "next/navigation"

// Module now lives on Organisation › Abo & Module.
export default function ModulesSettings() {
  redirect("/settings/subscription#modules")
}
