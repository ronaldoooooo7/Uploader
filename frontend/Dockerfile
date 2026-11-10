# UI image: build the React app, serve it with nginx (which also proxies /api to the backend).
ARG IMAGE_REGISTRY_PREFIX=

FROM ${IMAGE_REGISTRY_PREFIX}node:22.23.4-alpine AS build
ARG NPM_REGISTRY=https://registry.npmjs.org/
# UI settings, baked in at build time (from the root .env through docker compose; see .env.example)
ARG VITE_API_URL=/api
ARG VITE_HISTORY_REFRESH_MS=5000
ARG VITE_STATS_REFRESH_MS=10000
ARG VITE_UPLOAD_PARALLEL_PARTS=2
ENV VITE_API_URL=$VITE_API_URL \
    VITE_HISTORY_REFRESH_MS=$VITE_HISTORY_REFRESH_MS \
    VITE_STATS_REFRESH_MS=$VITE_STATS_REFRESH_MS \
    VITE_UPLOAD_PARALLEL_PARTS=$VITE_UPLOAD_PARALLEL_PARTS
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --registry "$NPM_REGISTRY" --no-audit --no-fund
COPY . .
RUN npm run build

# Checks for docker-compose.test.yml: typecheck, lint, format, unit tests. Results go to
# /results/frontend/, then the container idles so `--abort-on-container-exit` waits for the runner.
FROM build AS test
CMD ["sh", "-c", "mkdir -p /results/frontend && rm -f /results/frontend/* && { npm run typecheck && npm run lint && npm run format:check; } > /results/frontend/static_checks.txt 2>&1; checks=$?; npx vitest run --reporter=default --reporter=junit --outputFile.junit=/results/frontend/junit.xml > /results/frontend/output.txt 2>&1; tests=$?; if [ $checks -ne 0 ]; then echo 'static checks failed (see static_checks.txt)' >> /results/frontend/output.txt; fi; echo $(( checks || tests )) > /results/frontend/exit_code.txt; chmod -R a+rwX /results/frontend; exec sleep infinity"]

FROM ${IMAGE_REGISTRY_PREFIX}nginx:1.31.8-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
