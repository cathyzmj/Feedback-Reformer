import AssignRedirect from "@/components/AssignRedirect";

// /s alternates A/B. /s?v=B (the judges' QR) forces Questline.
// The query is read in the browser so this page stays static.
export default function SurveyEntry() {
  return <AssignRedirect />;
}
