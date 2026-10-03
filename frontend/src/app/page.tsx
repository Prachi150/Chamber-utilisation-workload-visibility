import { ChamberUtilisationDashboard } from "@/components/dashboard/ChamberUtilisationDashboard";

export default function Page() {
  // `navigation` is intentionally omitted: Chamber Detail / Test Detail routes
  // live in the host application and are wired in during integration.
  return <ChamberUtilisationDashboard />;
}
