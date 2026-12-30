import type { Metadata } from "next";
import { ProofView } from "@/components/proof-view";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Proof of funds" };

export default function ProofPage() {
  return (
    <>
      <PageHeader title="Proof of funds">
        <p>
          Every job has its own contract. This page asks the chain, straight from your browser, how much each
          contract holds and how much it owes. If one held too little, you would see it here.
        </p>
      </PageHeader>
      <ProofView />
    </>
  );
}
