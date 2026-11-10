import { QueryClient, type DefaultOptions, type UseMutationOptions } from "@tanstack/react-query";

import { ApiError } from "./api-error";

// Every request goes through lib/api-client, which only ever rejects with ApiError.
declare module "@tanstack/react-query" {
  interface Register {
    defaultError: ApiError;
  }
}

export const queryConfig: DefaultOptions = {
  queries: {
    refetchOnWindowFocus: false,
    // retry only problems that may go away (network, 5xx); never 4xx
    retry: (failureCount, error) => error instanceof ApiError && error.isRetryable && failureCount < 2,
  },
};

export function createQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: queryConfig });
}

/** Extra options for a query hook; `T` is the feature's `get...QueryOptions` function. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- same helper as bulletproof-react
export type QueryConfig<T extends (...args: any[]) => any> = Omit<ReturnType<T>, "queryKey" | "queryFn">;

export type MutationConfig<T extends (...args: never[]) => Promise<unknown>> = UseMutationOptions<
  Awaited<ReturnType<T>>,
  ApiError,
  Parameters<T>[0]
>;
