# An exact Node 22 patch (8 December 2026: 22.23.5): scripts/vps-bindings.mjs needs StatementSync.columns() from
# 22.16, and a moving tag would change the runtime between two builds of the same commit. Raise it deliberately.
FROM node:22.23.5-bookworm-slim
WORKDIR /srv/atlas
ENV CI=true CLOUDFLARE_CF_FETCH_ENABLED=false WRANGLER_SEND_METRICS=false WRANGLER_WRITE_LOGS=false
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN ATLAS_DEPLOY_TARGET=vps npm run build && node scripts/check-vps-build.mjs
ENV NODE_ENV=production ATLAS_DATA_DIR=/atlas-data ATLAS_ENV_FILE=/run/atlas/environment.json VINEXT_TRUSTED_HOSTS=atlasmarket.uz,www.atlasmarket.uz
# Production Contabo has US egress; Amazon verifies the warehouse ZIP on each new session.
ENV ATLAS_AMAZON_US_VPS_DIRECT=1
# Oh Polly US uses the public Shopify product and currency endpoints from Contabo.
ENV ATLAS_OH_POLLY_US_VPS_DIRECT=1
# Target US product pages and their public product service use Contabo US egress.
ENV ATLAS_TARGET_US_VPS_DIRECT=1
# Public, location-independent GETs can use this US host instead of waiting for the retired proxy.
ENV ATLAS_US_VPS_FALLBACK=1
USER node
EXPOSE 3000
CMD ["node","node_modules/vinext/dist/cli.js","start","--port","3000","--hostname","0.0.0.0"]
