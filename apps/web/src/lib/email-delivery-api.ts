import { useQueryClient } from '@tanstack/react-query';
import { useTicketsStore } from '@store/tickets.store';
import {
  useSettingsControllerGetEmailLogs,
  useSettingsControllerRetryAllFailedEmails,
  useSettingsControllerRetrySingleEmail,
  getSettingsControllerGetEmailLogsQueryKey,
  useSettingsControllerGetSystemTelemetry,
  getSettingsControllerGetSystemTelemetryQueryKey,
  useSettingsControllerSimulateDemoEvent,
} from '@api/endpoints/settings/settings';
import {
  useTicketsControllerGetEmailLogs,
  useTicketsControllerRetryEmailLog,
  getTicketsControllerGetEmailLogsQueryKey,
} from '@api/endpoints/tickets/tickets';
import {
  useNotificationsControllerGetPreferences,
  useNotificationsControllerUpdatePreferences,
  getNotificationsControllerGetPreferencesQueryKey,
} from '@api/endpoints/notifications/notifications';
import type {
  SettingsControllerGetEmailLogsParams,
  UpdateNotificationPreferencesDto,
  SystemTelemetryResponseDto,
  SimulateDemoEventDto,
  SimulateDemoEventResponseDto,
} from '@api/model';

export interface EmailDeliverySummary {
  sentCount: number;
  retryingCount: number;
  failedRetryableCount: number;
  failedPermanentCount: number;
  totalFailedCount: number;
  suppressedCount?: number;
}

export interface EmailDeliveryLogItem {
  id: string;
  recipientEmail: string;
  templateKey: string;
  subject: string;
  status: 'PENDING' | 'QUEUED' | 'PROCESSING' | 'RETRYING' | 'SENT' | 'FAILED' | 'SUPPRESSED';
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  isRetryable: boolean;
  transport?: string | null;
  messageId?: string | null;
  nextRetryAt: string | null;
  createdAt: string;
  sentAt: string | null;
  ticketId: string | null;
  userId: string | null;
}

export interface EmailLogsResponse {
  summary: EmailDeliverySummary;
  items: EmailDeliveryLogItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface UserNotificationPreferences {
  emailNotificationsEnabled: boolean;
  preferences: Record<string, boolean>;
}

export function useEmailDeliveryLogs(
  params?: SettingsControllerGetEmailLogsParams,
  options?: { enabled?: boolean; refetchInterval?: number | false },
) {
  const isEnabled = options?.enabled ?? true;
  const query = useSettingsControllerGetEmailLogs(params || {}, {
    query: {
      enabled: isEnabled,
      staleTime: 5000,
      refetchInterval: options?.refetchInterval ?? false,
    },
  });

  return {
    ...query,
    data: query.data as unknown as EmailLogsResponse | undefined,
  };
}

export function useRetryAllFailedEmails() {
  const queryClient = useQueryClient();
  const mutation = useSettingsControllerRetryAllFailedEmails();

  return {
    ...mutation,
    mutateAsync: async () => {
      const result = await mutation.mutateAsync();
      await queryClient.invalidateQueries({
        queryKey: getSettingsControllerGetEmailLogsQueryKey(),
      });
      return result as unknown as { count: number };
    },
  };
}

export function useRetrySingleEmail() {
  const queryClient = useQueryClient();
  const mutation = useSettingsControllerRetrySingleEmail();

  return {
    ...mutation,
    mutateAsync: async (logId: string) => {
      const result = await mutation.mutateAsync({ id: logId });
      await queryClient.invalidateQueries({
        queryKey: getSettingsControllerGetEmailLogsQueryKey(),
      });
      return result;
    },
  };
}

export function useTicketEmailLogs(ticketId?: string) {
  const query = useTicketsControllerGetEmailLogs(ticketId || '', {
    query: {
      enabled: Boolean(ticketId),
      staleTime: 5000,
    },
  });

  return {
    ...query,
    data: (query.data as unknown as EmailDeliveryLogItem[]) || [],
  };
}

export function useRetryTicketEmail(ticketId: string) {
  const queryClient = useQueryClient();
  const mutation = useTicketsControllerRetryEmailLog();

  return {
    ...mutation,
    mutateAsync: async (logId: string) => {
      const result = await mutation.mutateAsync({ id: ticketId, logId });
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: getTicketsControllerGetEmailLogsQueryKey(ticketId),
        }),
        queryClient.invalidateQueries({
          queryKey: getSettingsControllerGetEmailLogsQueryKey(),
        }),
      ]);
      return result;
    },
  };
}

export function useUserNotificationPreferences(options?: { enabled?: boolean }) {
  const query = useNotificationsControllerGetPreferences({
    query: {
      enabled: options?.enabled ?? true,
      staleTime: 30000,
    },
  });

  return {
    ...query,
    data: query.data as unknown as UserNotificationPreferences | undefined,
  };
}

export function useUpdateUserNotificationPreferences() {
  const queryClient = useQueryClient();
  const mutation = useNotificationsControllerUpdatePreferences();

  return {
    ...mutation,
    mutateAsync: async (payload: UpdateNotificationPreferencesDto) => {
      const result = await mutation.mutateAsync({ data: payload });
      await queryClient.invalidateQueries({
        queryKey: getNotificationsControllerGetPreferencesQueryKey(),
      });
      return result as unknown as UserNotificationPreferences;
    },
  };
}

export function useSystemTelemetryQuery(options?: {
  enabled?: boolean;
  refetchInterval?: number | false;
}) {
  const query = useSettingsControllerGetSystemTelemetry({
    query: {
      enabled: options?.enabled ?? true,
      refetchInterval: options?.refetchInterval ?? false,
      staleTime: 3000,
    },
  });

  return {
    ...query,
    data: query.data as unknown as SystemTelemetryResponseDto | undefined,
  };
}

export function useSimulateDemoEventMutation() {
  const queryClient = useQueryClient();
  const mutation = useSettingsControllerSimulateDemoEvent();

  return {
    ...mutation,
    mutateAsync: async (data: SimulateDemoEventDto) => {
      const result = (await mutation.mutateAsync({
        data,
      })) as unknown as SimulateDemoEventResponseDto;

      if (data.type === 'RESET_DEMO') {
        useTicketsStore.getState().resetTicketsStore();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('ticketsupport:demo-reset'));
        }
        await queryClient.invalidateQueries();
        return result;
      }

      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: getSettingsControllerGetSystemTelemetryQueryKey(),
        }),
        queryClient.invalidateQueries({
          queryKey: getSettingsControllerGetEmailLogsQueryKey(),
        }),
        queryClient.invalidateQueries({ queryKey: ['tickets'] }),
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] }),
        queryClient.invalidateQueries({ queryKey: ['kb-admin-articles'] }),
        queryClient.invalidateQueries({ queryKey: ['kb-stats'] }),
        queryClient.invalidateQueries({ queryKey: ['kb-articles'] }),
        queryClient.invalidateQueries({ queryKey: ['canned-responses'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['incident-banners'] }),
        queryClient.invalidateQueries({ queryKey: ['reports-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-invites'] }),
        queryClient.invalidateQueries({ queryKey: ['agents'] }),
      ]);

      return result;
    },
  };
}
