"use client";

import { apiFetch, throwHttpError } from "@/lib/apiClient";
import { ConfigSchema, type CreateVaultRequestSchema } from "@reef/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

const CreateVaultResponseSchema = z.object({
  vault_id: z.string().min(1),
  name: z.string().min(1),
  config: ConfigSchema,
});

export type CreateVaultRequest = z.input<typeof CreateVaultRequestSchema>;
export type CreatedVault = z.infer<typeof CreateVaultResponseSchema>;

export function useCreateVault() {
  const queryClient = useQueryClient();

  return useMutation<CreatedVault, Error, CreateVaultRequest>({
    mutationFn: async (request) => {
      const res = await apiFetch("/api/vaults", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      if (!res.ok) {
        await throwHttpError(res, `POST /api/vaults returned ${res.status}`);
      }
      return CreateVaultResponseSchema.parse(await res.json());
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["vaults"] });
    },
  });
}
