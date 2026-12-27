import type { Metadata } from "next";

import { RunList } from "@/components/evolution/RunList";

export const metadata: Metadata = { title: "Runs" };

export default function Page() {
  return <RunList />;
}
