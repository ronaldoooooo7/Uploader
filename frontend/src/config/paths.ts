import { env } from "./env";

export const paths = {
  auth: {
    login: {
      path: "/login",
      getHref: (redirectTo?: string | null) =>
        `/login${redirectTo ? `?redirectTo=${encodeURIComponent(redirectTo)}` : ""}`,
    },
  },
  app: {
    uploads: { path: "/", getHref: () => "/" },
    elastic: { path: "/elastic", getHref: () => "/elastic" },
  },
  /** Swagger UI served by the backend (D41). */
  apiDocs: { getHref: () => `${env.API_URL}/docs/` },
} as const;
