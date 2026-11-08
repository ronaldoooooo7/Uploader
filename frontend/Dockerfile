# UI image: build the React app, serve it with nginx (which also proxies /api to the backend).
ARG IMAGE_REGISTRY_PREFIX=

FROM ${IMAGE_REGISTRY_PREFIX}node:22.23.4-alpine AS build
ARG NPM_REGISTRY=https://registry.npmjs.org/
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --registry "$NPM_REGISTRY" --no-audit --no-fund
COPY . .
RUN npm run build

# Unit tests (docker-compose.test.yml): results go to /results/frontend/, then the container idles
# so `--abort-on-container-exit` keeps waiting for the main test runner.
FROM build AS test
CMD ["sh", "-c", "mkdir -p /results/frontend && rm -f /results/frontend/* && npx vitest run --reporter=default --reporter=junit --outputFile.junit=/results/frontend/junit.xml > /results/frontend/output.txt 2>&1; echo $? > /results/frontend/exit_code.txt; chmod -R a+rwX /results/frontend; exec sleep infinity"]

FROM ${IMAGE_REGISTRY_PREFIX}nginx:1.31.8-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
