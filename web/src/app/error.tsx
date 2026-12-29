"use client";

import { Button, PageHeader } from "@/components/ui";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert">
      <PageHeader title="This page stopped working">
        <p>Your money is not affected; it stays in the contracts. Loading the page again usually helps.</p>
      </PageHeader>
      <Button onClick={reset}>Load again</Button>
    </div>
  );
}
