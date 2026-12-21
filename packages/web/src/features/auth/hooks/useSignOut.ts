"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { signOutOfWorkspace } from "../signOut.actions";
import { navigateToSignOutTarget } from "../signOutNavigation";

export function useSignOut() {
  const router = useRouter();

  return useMutation({
    mutationFn: signOutOfWorkspace,
    onSuccess: (result) => {
      if (result.redirectUrl) {
        navigateToSignOutTarget(result.redirectUrl);
        return;
      }
      router.push("/login");
      router.refresh();
    },
  });
}
