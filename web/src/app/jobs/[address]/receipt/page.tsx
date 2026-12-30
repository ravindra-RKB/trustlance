import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAddress, isAddress } from "viem";
import { ReceiptView } from "@/components/receipt-view";

export const metadata: Metadata = { title: "Payment statement" };

export default async function ReceiptPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!isAddress(address, { strict: false })) notFound();
  return <ReceiptView escrow={getAddress(address.toLowerCase())} />;
}
