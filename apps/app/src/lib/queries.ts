import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CreateInviteInput,
  CreateInviteResponse,
  CreateStorageUnitInput,
  InventorySummaryResponse,
  StorageUnitListResponse,
  StorageUnitSummary,
  WineListResponse,
} from "@wine-stewart/shared";
import { apiRequest } from "./api-client";
import { useAuth } from "./auth-context";

function useScope() {
  const { apiBaseUrl, token, activeInventoryId } = useAuth();
  return { apiBaseUrl, token, inventoryId: activeInventoryId };
}

export function useSummary() {
  const { apiBaseUrl, token, inventoryId } = useScope();
  return useQuery({
    queryKey: ["summary", inventoryId],
    enabled: Boolean(token && inventoryId),
    queryFn: () =>
      apiRequest<InventorySummaryResponse>(apiBaseUrl, `/inventories/${inventoryId}/summary`, {
        token,
      }),
  });
}

export function useWines() {
  const { apiBaseUrl, token, inventoryId } = useScope();
  return useQuery({
    queryKey: ["wines", inventoryId],
    enabled: Boolean(token && inventoryId),
    queryFn: () =>
      apiRequest<WineListResponse>(apiBaseUrl, `/inventories/${inventoryId}/wines`, { token }),
  });
}

export function useStorageUnits() {
  const { apiBaseUrl, token, inventoryId } = useScope();
  return useQuery({
    queryKey: ["storage-units", inventoryId],
    enabled: Boolean(token && inventoryId),
    queryFn: () =>
      apiRequest<StorageUnitListResponse>(
        apiBaseUrl,
        `/inventories/${inventoryId}/storage-units`,
        { token }
      ),
  });
}

export function useCreateStorageUnit() {
  const { apiBaseUrl, token, inventoryId } = useScope();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateStorageUnitInput) =>
      apiRequest<StorageUnitSummary>(apiBaseUrl, `/inventories/${inventoryId}/storage-units`, {
        method: "POST",
        body: input,
        token,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["storage-units", inventoryId] });
      queryClient.invalidateQueries({ queryKey: ["summary", inventoryId] });
    },
  });
}

export function useCreateInvite() {
  const { apiBaseUrl, token, inventoryId } = useScope();
  const queryClient = useQueryClient();
  const { refreshSession } = useAuth();

  return useMutation({
    mutationFn: (input: CreateInviteInput) =>
      apiRequest<CreateInviteResponse>(apiBaseUrl, "/invites", {
        method: "POST",
        body: input,
        token,
      }),
    onSuccess: async () => {
      queryClient.invalidateQueries({ queryKey: ["summary", inventoryId] });
      await refreshSession();
    },
  });
}
