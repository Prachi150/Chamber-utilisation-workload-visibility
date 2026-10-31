import { ChamberUtilisationDashboard } from "@/components/dashboard/ChamberUtilisationDashboard";

export default function Page() {
  // Links to each chamber's IOsense page come from "chamberPageUrl" in public/dashboard-config.json.
  return <ChamberUtilisationDashboard />;
}
