"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { HttpError } from "@/lib/apiClient";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { useSignIn } from "../hooks/useSignIn";

export interface LoginFormProps {
  /** Where to send the browser after a successful login. */
  redirectTo?: string;
}

export function LoginForm({ redirectTo = "/" }: LoginFormProps) {
  const router = useRouter();
  const t = useTranslations("auth.form");
  const signIn = useSignIn();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [navigationPending, startNavigation] = useTransition();
  const passwordRef = useRef<HTMLInputElement>(null);
  const busy = signIn.isPending || navigationPending;
  // An HttpError carries the backend's message; anything else never got a
  // usable response.
  const error = signIn.error
    ? (signIn.error as Partial<HttpError>).status === undefined
      ? t("networkError")
      : signIn.error.message
    : null;

  useEffect(() => {
    if (error && !busy) passwordRef.current?.focus();
  }, [error, busy]);

  function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    signIn.mutate(
      { username, password },
      {
        onSuccess: () =>
          startNavigation(() => {
            router.push(redirectTo);
            router.refresh();
          }),
      },
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex w-full max-w-sm flex-col gap-3"
      data-testid="akb-login-form"
    >
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor="login-username" className="text-muted-foreground">
          {t("username")}
        </label>
        <Input
          id="login-username"
          type="text"
          name="username"
          autoComplete="username"
          spellCheck={false}
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          disabled={busy}
          data-testid="login-username"
        />
      </div>
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor="login-password" className="text-muted-foreground">
          {t("password")}
        </label>
        <Input
          id="login-password"
          ref={passwordRef}
          type="password"
          name="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={busy}
          data-testid="login-password"
        />
      </div>
      {error && (
        <p
          role="alert"
          aria-live="polite"
          className="rounded-md border border-destructive-focus/30 bg-destructive-fill/5 px-3 py-2 text-sm text-destructive-text"
        >
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy} data-testid="login-submit">
        {busy && (
          <Spinner
            aria-hidden="true"
            className="size-3.5"
            data-testid="login-submit-spinner"
          />
        )}
        <span>{busy ? t("signingIn") : t("signIn")}</span>
      </Button>
    </form>
  );
}
