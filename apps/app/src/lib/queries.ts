import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AddBottlesResponse,
  AddPurchaseAndBottlesInput,
  BootstrapStatus,
  ClearInventoryDataResponse,
  ImportWinesInput,
  ImportWinesResponse,
  ConsumeBottleInput,
  ConsumeBottleResponse,
  CreateInviteInput,
  CreateInviteResponse,
  CreateInventoryInput,
  AdminInventoryListResponse,
  AdminInventorySummary,
  InviteHistoryResponse,
  ApiTokenInfo,
  IssueApiTokenResponse,
  BottleSummary,
  LabelScanResponse,
  CreateStorageUnitInput,
  InventorySummaryResponse,
  MoveBottleResponse,
  ReviewSummary,
  StorageUnitListResponse,
  StorageUnitSummary,
  PurchaseSummary,
  StorageUnitUpdateResponse,
  UpdatePurchaseInput,
  UpdateStorageUnitInput,
  UpdateWineInput,
  UpsertReviewInput,
  WineListItem,
  WineDetailResponse,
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
      queryClient.invalidateQueries({ queryKey: ["invites", inventoryId] });
      await refreshSession();
    },
  });
}

export function useWineDetail(wineId: string | null) {
  const { apiBaseUrl, token, inventoryId } = useScope();
  return useQuery({
    queryKey: ["wine-detail", inventoryId, wineId],
    enabled: Boolean(token && inventoryId && wineId),
    queryFn: () =>
      apiRequest<WineDetailResponse>(
        apiBaseUrl,
        `/inventories/${inventoryId}/wines/${wineId}`,
        { token }
      ),
  });
}

function invalidateCellar(queryClient: ReturnType<typeof useQueryClient>, inventoryId: string | null) {
  queryClient.invalidateQueries({ queryKey: ["wines", inventoryId] });
  queryClient.invalidateQueries({ queryKey: ["summary", inventoryId] });
  queryClient.invalidateQueries({ queryKey: ["storage-units", inventoryId] });
  queryClient.invalidateQueries({ queryKey: ["wine-detail", inventoryId] });
}

export function useMoveBottle() {
  const { apiBaseUrl, token, inventoryId } = useScope();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: { bottleId: string; targetSlotDisplayCode: string }) =>
      apiRequest<MoveBottleResponse>(
        apiBaseUrl,
        `/inventories/${inventoryId}/bottles/${input.bottleId}/move`,
        { method: "PATCH", body: { targetSlotDisplayCode: input.targetSlotDisplayCode }, token }
      ),
    onSuccess: () => invalidateCellar(queryClient, inventoryId),
  });
}

export function useSaveReview() {
  const { apiBaseUrl, token, inventoryId } = useScope();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpsertReviewInput) =>
      apiRequest<ReviewSummary>(apiBaseUrl, `/inventories/${inventoryId}/reviews`, {
        method: "POST",
        body: input,
        token,
      }),
    onSuccess: () => invalidateCellar(queryClient, inventoryId),
  });
}

export function useConsumeBottle() {
  const { apiBaseUrl, token, inventoryId } = useScope();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: ConsumeBottleInput) =>
      apiRequest<ConsumeBottleResponse>(
        apiBaseUrl,
        `/inventories/${inventoryId}/bottles/consume`,
        { method: "POST", body: input, token }
      ),
    onSuccess: () => invalidateCellar(queryClient, inventoryId),
  });
}

export function useAddBottles() {
  const { apiBaseUrl, token, inventoryId } = useScope();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: AddPurchaseAndBottlesInput) =>
      apiRequest<AddBottlesResponse>(apiBaseUrl, `/inventories/${inventoryId}/bottles/add`, {
        method: "POST",
        body: input,
        token,
      }),
    onSuccess: () => invalidateCellar(queryClient, inventoryId),
  });
}

export function useBootstrapStatus() {
  const { apiBaseUrl } = useScope();
  return useQuery({
    queryKey: ["bootstrap", apiBaseUrl],
    staleTime: 60_000,
    queryFn: () => apiRequest<BootstrapStatus>(apiBaseUrl, "/auth/bootstrap"),
  });
}

export function useUpdateStorageUnit(unitId: string | null) {
  const { apiBaseUrl, token, inventoryId } = useScope();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpdateStorageUnitInput) =>
      apiRequest<StorageUnitUpdateResponse>(
        apiBaseUrl,
        `/inventories/${inventoryId}/storage-units/${unitId}`,
        { method: "PATCH", body: input, token }
      ),
    onSuccess: () => invalidateCellar(queryClient, inventoryId),
  });
}

export function useImportWines() {
  const { apiBaseUrl, token, inventoryId } = useScope();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: ImportWinesInput) =>
      apiRequest<ImportWinesResponse>(apiBaseUrl, `/inventories/${inventoryId}/import`, {
        method: "POST",
        body: input,
        token,
      }),
    onSuccess: (result) => {
      if (!result.dryRun) invalidateCellar(queryClient, inventoryId);
    },
  });
}

export function useClearInventoryData() {
  const { apiBaseUrl, token, inventoryId } = useScope();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (confirm: string) =>
      apiRequest<ClearInventoryDataResponse>(apiBaseUrl, `/inventories/${inventoryId}/danger/data`, {
        method: "DELETE",
        body: { confirm },
        token,
      }),
    onSuccess: () => invalidateCellar(queryClient, inventoryId),
  });
}

export function useUpdateWine(wineId: string | null) {
  const { apiBaseUrl, token, inventoryId } = useScope();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: UpdateWineInput) =>
      apiRequest<WineListItem>(apiBaseUrl, `/inventories/${inventoryId}/wines/${wineId}`, {
        method: "PATCH",
        body: input,
        token,
      }),
    onSuccess: () => invalidateCellar(queryClient, inventoryId),
  });
}

export function useUpdatePurchase(wineId: string | null) {
  const { apiBaseUrl, token, inventoryId } = useScope();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      purchaseId,
      input,
    }: {
      purchaseId: string;
      input: UpdatePurchaseInput;
    }) =>
      apiRequest<PurchaseSummary>(
        apiBaseUrl,
        `/inventories/${inventoryId}/wines/${wineId}/purchases/${purchaseId}`,
        { method: "PATCH", body: input, token }
      ),
    onSuccess: () => invalidateCellar(queryClient, inventoryId),
  });
}

export function useInvites(inventoryId: string | null) {
  const { apiBaseUrl, token } = useScope();

  return useQuery({
    queryKey: ["invites", inventoryId],
    enabled: Boolean(token && inventoryId),
    queryFn: () =>
      apiRequest<InviteHistoryResponse>(apiBaseUrl, `/invites?inventoryId=${inventoryId}`, { token }),
  });
}

export function useAdminInventories(enabled: boolean) {
  const { apiBaseUrl, token } = useScope();

  return useQuery({
    queryKey: ["admin-inventories"],
    enabled: Boolean(enabled && token),
    queryFn: () => apiRequest<AdminInventoryListResponse>(apiBaseUrl, "/admin/inventories", { token }),
  });
}

export function useCreateInventory() {
  const { apiBaseUrl, token } = useScope();
  const queryClient = useQueryClient();
  const { refreshSession } = useAuth();

  return useMutation({
    mutationFn: (input: CreateInventoryInput) =>
      apiRequest<AdminInventorySummary>(apiBaseUrl, "/admin/inventories", {
        method: "POST",
        body: input,
        token,
      }),
    onSuccess: async () => {
      queryClient.invalidateQueries({ queryKey: ["admin-inventories"] });
      await refreshSession();
    },
  });
}

export function useApiToken(inventoryId: string | null) {
  const { apiBaseUrl, token } = useScope();

  return useQuery({
    queryKey: ["api-token", inventoryId],
    enabled: Boolean(token && inventoryId),
    queryFn: () =>
      apiRequest<ApiTokenInfo>(apiBaseUrl, `/inventories/${inventoryId}/api-token`, { token }),
  });
}

export function useIssueApiToken(inventoryId: string | null) {
  const { apiBaseUrl, token } = useScope();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () =>
      apiRequest<IssueApiTokenResponse>(apiBaseUrl, `/inventories/${inventoryId}/api-token`, {
        method: "POST",
        token,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["api-token", inventoryId] }),
  });
}

export function useRevokeApiToken(inventoryId: string | null) {
  const { apiBaseUrl, token } = useScope();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () =>
      apiRequest<ApiTokenInfo>(apiBaseUrl, `/inventories/${inventoryId}/api-token`, {
        method: "DELETE",
        token,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["api-token", inventoryId] }),
  });
}

export function useUpdateConsumedBottle() {
  const { apiBaseUrl, token, inventoryId } = useScope();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ bottleId, consumedAt }: { bottleId: string; consumedAt: string }) =>
      apiRequest<BottleSummary>(apiBaseUrl, `/inventories/${inventoryId}/bottles/${bottleId}`, {
        method: "PATCH",
        body: { consumedAt },
        token,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["wine-detail"] });
      invalidateCellar(queryClient, inventoryId);
    },
  });
}

/**
 * Manual refresh for "someone else changed the cellar while I was away".
 * Invalidates everything scoped to the active cellar and waits for the refetch so the
 * pull-to-refresh spinner (or the header button) reflects the real round trip.
 */
export function useRefreshCellar() {
  const { inventoryId } = useScope();
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["summary", inventoryId] }),
        queryClient.invalidateQueries({ queryKey: ["wines", inventoryId] }),
        queryClient.invalidateQueries({ queryKey: ["storage-units", inventoryId] }),
        queryClient.invalidateQueries({ queryKey: ["wine-detail"] }),
        queryClient.invalidateQueries({ queryKey: ["invites", inventoryId] }),
        queryClient.invalidateQueries({ queryKey: ["api-token", inventoryId] }),
        queryClient.invalidateQueries({ queryKey: ["admin-inventories"] }),
        queryClient.invalidateQueries({ queryKey: ["bootstrap"] }),
      ]);
      await queryClient.refetchQueries({ type: "active" });
    } finally {
      setRefreshing(false);
    }
  };

  return { refreshing, refresh };
}

export function useScanLabel() {
  const { apiBaseUrl, token, inventoryId } = useScope();

  return useMutation({
    mutationFn: (input: { dataBase64: string; mime: string }) =>
      apiRequest<LabelScanResponse>(apiBaseUrl, `/inventories/${inventoryId}/wines/scan`, {
        method: "POST",
        body: input,
        token,
      }),
  });
}
