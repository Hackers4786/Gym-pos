FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV PUPPETEER_SKIP_DOWNLOAD=true NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
RUN npm run build

FROM node:24-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-liberation ca-certificates gosu \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PUPPETEER_SKIP_DOWNLOAD=true \
 GYM_BACKEND=local GYM_DATA_PATH=/var/data/gym.sqlite \
 GYM_WHATSAPP_DATA_PATH=/var/data/whatsapp GYM_BROWSER_PATH=/usr/bin/chromium \
 GYM_BROWSER_NO_SANDBOX=1 PORT=10000
COPY --from=build --chown=node:node /app /app
COPY docker-entrypoint.sh /usr/local/bin/gym-entrypoint
RUN chmod 755 /usr/local/bin/gym-entrypoint
EXPOSE 10000
ENTRYPOINT ["/usr/local/bin/gym-entrypoint"]
CMD ["npm","start","--","-H","0.0.0.0"]
