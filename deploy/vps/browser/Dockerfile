FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium xvfb xauth ca-certificates fonts-liberation iptables && rm -rf /var/lib/apt/lists/*
WORKDIR /gateway
COPY deploy/upcloud/package*.json ./
RUN npm ci --no-audit --no-fund
COPY deploy/upcloud/browser-engine.mjs deploy/upcloud/importer-proxy-server.mjs deploy/upcloud/merchant-engines.mjs ./
COPY deploy/vps/browser/server.mjs deploy/vps/browser/init.sh ./
COPY supported-store-hosts.json importer-engine-hints.json ./
CMD ["sh","init.sh"]
