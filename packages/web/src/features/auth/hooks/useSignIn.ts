"use client";

import { reconcileAkbAccount } from "@/lib/akb/accountReconcile";
import { apiFetch, throwHttpError } from "@/lib/apiClient";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { CURRENT_USER_QUERY_KEY } from "./useCurrentUser";

export interface SignInCredentials {
  username: string;
  password: string;
}

export function useSignIn() {
  const queryClient = useQueryClient();
  const t = useTranslations("auth.form");

  return useMutation<void, Error, SignInCredentials>({
    mutationFn: async (credentials) => {
      const res = await apiFetch("/api/auth/akb/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(credentials),
      });
      if (!res.ok) {
        await throwHttpError(res, t("signInFailed"));
      }
      // AKB is the auth boundary — clear the previous account's
      // workspace-scoped browser state before entering the app, so a
      // different account does not inherit stale vaults/issues or active
      // vault. Same-account re-login is a no-op inside reconcile.
      const body = (await res.json().catch(() => null)) as {
        user?: { id?: string };
      } | null;
      const akbUserId = body?.user?.id;
      if (akbUserId) {
        await reconcileAkbAccount(akbUserId);
      }
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: CURRENT_USER_QUERY_KEY }),
  });
}
