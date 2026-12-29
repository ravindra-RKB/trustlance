"use client";

import { type ReactNode, useState } from "react";
import { stringToBytes } from "viem";
import { Button, Field } from "./ui";

/** One text field with a length check in bytes, because that is what the contracts limit. */
export function TextForm({
  label,
  hint,
  minLength = 1,
  maxBytes = 1000,
  submitLabel,
  variant,
  onSubmit,
  children,
}: {
  label: string;
  hint?: string;
  minLength?: number;
  maxBytes?: number;
  submitLabel: string;
  variant?: Parameters<typeof Button>[0]["variant"];
  onSubmit: (text: string) => void;
  children?: ReactNode;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      noValidate
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const value = text.trim();
        const bytes = stringToBytes(value).length;
        if (value.length < minLength) setError(`Write at least ${minLength} characters.`);
        else if (bytes > maxBytes)
          setError(`This is ${bytes - maxBytes} bytes too long. Shorten it a little.`);
        else {
          setError(null);
          onSubmit(value);
        }
      }}
    >
      <Field label={label} hint={hint} error={error}>
        {(props) => (
          <textarea
            {...props}
            className="field min-h-24"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        )}
      </Field>
      {children}
      <Button type="submit" variant={variant}>
        {submitLabel}
      </Button>
    </form>
  );
}
