FROM node:24.14.0-bookworm-slim@sha256:d8e448a56fc63242f70026718378bd4b00f8c82e78d20eefb199224a4d8e33d8
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright CI=true
RUN apt-get update && apt-get install -y --no-install-recommends git \
    && npm install --global pnpm@11.25.0 playwright@1.65.0 \
    && playwright install --with-deps --only-shell chromium \
    && rm -rf /var/lib/apt/lists/* /root/.npm
WORKDIR /work
