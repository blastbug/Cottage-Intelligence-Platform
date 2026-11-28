import { redirect } from "next/navigation";

export default function AeoRedirect() {
  redirect("/performance?tab=aeo");
}
