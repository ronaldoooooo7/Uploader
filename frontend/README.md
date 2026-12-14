# Uploader frontend

The web workspace uses React, TypeScript, Vite, and Ant Design. Django handles authentication and upload authorization. The upload engine transfers file parts using MinIO's presigned URLs.

## Local setup

Use Node.js 22, matching the Docker build. Start [Django](../backend/README.md#local-setup) on port `8000`, then run the following from `frontend/`:

```sh
npm ci
npm run dev
```

The default Vite URL is [http://localhost:8080/](http://localhost:8080/). If that port is in use, run `npm run dev -- --port 8081 --strictPort` to choose port `8081` explicitly.

Vite reads the `VITE_*` settings from the root `.env.local` locally (and from `.env.docker` at Docker build time via Compose build args). Keep `VITE_API_URL=/api` for the default same-origin setup. Vite proxies API and `/uploads` requests to Django/MinIO in development, and nginx handles the proxy in the Docker image. Restart Vite after changing local frontend settings and rebuild the Docker image for production changes.

## Verify and build

```sh
npm run check
npm run build
```

`npm run check` runs TypeScript, ESLint, Prettier, and Vitest. The production build writes to `dist/`. See the [operations guide](../agent_docs/OPERATIONS.md#testing) for integration testing.
