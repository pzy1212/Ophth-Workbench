import type { Metadata } from "next";

import CasesClient from "./cases-client";

export const metadata: Metadata = {
  title: "病例精读",
  description: "眼科病例精读与证据追溯",
};

export default function CasesPage() {
  return <CasesClient />;
}
