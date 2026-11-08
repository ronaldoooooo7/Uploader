# Backend image (Django + gunicorn). Also used for the worker and the test runner.
ARG IMAGE_REGISTRY_PREFIX=
FROM ${IMAGE_REGISTRY_PREFIX}python:3.12.16-slim

ARG PIP_INDEX_URL=https://pypi.org/simple
ARG INSTALL_TEST_DEPS=false

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

COPY requirements.txt requirements-test.txt ./
RUN pip install --index-url "$PIP_INDEX_URL" -r requirements.txt \
 && if [ "$INSTALL_TEST_DEPS" = "true" ]; then pip install --index-url "$PIP_INDEX_URL" -r requirements-test.txt; fi

COPY . .
RUN chmod +x docker/entrypoint.sh docker/run_tests.sh \
 && useradd --system --uid 10001 --home-dir /app app \
 && mkdir -p /app/staticfiles \
 && chown -R app /app

USER app
EXPOSE 8000
ENTRYPOINT ["/app/docker/entrypoint.sh"]
CMD ["web"]
