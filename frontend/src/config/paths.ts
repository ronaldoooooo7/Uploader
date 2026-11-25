import { env } from "./env";

export const paths = {
  auth: {
    password: { path: "/change-password" },
    login: {
      path: "/login",
      getHref: (redirectTo?: string | null) =>
        `/login${redirectTo ? `?redirectTo=${encodeURIComponent(redirectTo)}` : ""}`,
    },
  },
  app: {
    audit: { path: "/audit-management" },
    targets: { path: "/audit-management/targets" },
    records: { path: "/audit-management/records" },
    audits: { path: "/audit-management/audits" },
    offlineTechnology: { path: "/offline-technology-property" },
    users: { path: "/users" },
    profile: { path: "/profile" },
    uploads: { path: "/", getHref: () => "/" },
  },
  /** Swagger UI served by the backend (D41). */
  apiDocs: { getHref: () => `${env.API_URL}/docs/` },
} as const;
