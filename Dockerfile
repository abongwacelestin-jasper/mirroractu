# MirrorActu: ONE image for all three services. What a container does is chosen when it
# starts, by the APP_TARGET variable:
#
#   APP_TARGET=site    the public website           (default)   nginx, port $PORT or 8080
#   APP_TARGET=admin   the staff dashboard                        nginx, port $PORT or 8080
#   APP_TARGET=api     the API                                    node,  port $PORT or 4000
#
# Every service on Railway (or anywhere else) is built from this same file and differs only
# in that one variable, so there is nothing to get wrong in build settings.
#
#   docker build -t mirroractu .
#   docker run -p 8080:8080 mirroractu                          the public site
#   docker run -p 8081:8080 -e APP_TARGET=admin mirroractu      the dashboard
#   docker run -p 4000:4000 -e APP_TARGET=api -e DATABASE_URL=… mirroractu

# ---------- 1. Build the two websites ----------
FROM node:22-alpine AS web-build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .

# Optional build-time settings. Leave the AdSense ones empty for no adverts at all.
# The site's AdSense publisher id (public: it is in ads.txt). Set it to "off" on the host for no Google adverts.
ARG VITE_ADSENSE_CLIENT="ca-pub-4594427767712049"
ARG VITE_ADSENSE_SLOT_LEADERBOARD=""
ARG VITE_ADSENSE_SLOT_MPU=""
ARG VITE_ADSENSE_SLOT_HALFPAGE=""
ARG VITE_ADSENSE_SLOT_INFEED=""
ARG VITE_IMA_AD_TAG=""
ARG VITE_GEO_ENDPOINT=""
# The public site's address, used by the dashboard for its "View the site" links.
ARG VITE_SITE_URL=""
# "true" only for a demonstration build: the sample edition, labelled "Sample data".
ARG VITE_DEMO=""
# "true" only with real, signed advertisers: house adverts and /offers. And the partner popup.
ARG VITE_HOUSE_ADS=""
ARG VITE_PARTNER_PROMO=""
ENV VITE_ADSENSE_CLIENT=$VITE_ADSENSE_CLIENT \
    VITE_ADSENSE_SLOT_LEADERBOARD=$VITE_ADSENSE_SLOT_LEADERBOARD \
    VITE_ADSENSE_SLOT_MPU=$VITE_ADSENSE_SLOT_MPU \
    VITE_ADSENSE_SLOT_HALFPAGE=$VITE_ADSENSE_SLOT_HALFPAGE \
    VITE_ADSENSE_SLOT_INFEED=$VITE_ADSENSE_SLOT_INFEED \
    VITE_IMA_AD_TAG=$VITE_IMA_AD_TAG \
    VITE_GEO_ENDPOINT=$VITE_GEO_ENDPOINT \
    VITE_SITE_URL=$VITE_SITE_URL \
    VITE_DEMO=$VITE_DEMO \
    VITE_HOUSE_ADS=$VITE_HOUSE_ADS \
    VITE_PARTNER_PROMO=$VITE_PARTNER_PROMO

# Two separate builds from the same code: the public site contains no dashboard, and the
# dashboard contains no public pages (see src/lib/target.ts).
RUN npm run typecheck \
 && VITE_APP_TARGET=site  npx vite build --outDir dist-site \
 && VITE_APP_TARGET=admin npx vite build --outDir dist-admin \
 && find dist-site/assets -type f \( -name '*.js' -o -name '*.css' -o -name '*.svg' \) -size +1k -exec gzip -9 -k {} +
# The last step saves a compressed copy (.gz) of each of the public site's scripts and style sheets
# next to it, made once at the strongest setting, which nginx sends as it is (gzip_static in
# deploy/nginx.site.conf.template) instead of compressing the same file again for every request.

# ---------- 2. Build the API ----------
FROM node:22-alpine AS api-build
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY server/ ./
# The snapshot the API loads into an empty database on first start.
COPY src/data /app/src/data
# Citation formats, shared with the website (server/src/seo.ts). It imports nothing else.
COPY src/lib/cite.ts /app/src/lib/cite.ts
# The For you timeline's API contract, shared with the website (types only).
COPY src/live/timelineApi.ts /app/src/live/timelineApi.ts
# The Flights page's API contract (types only).
COPY src/live/flightsApi.ts /app/src/live/flightsApi.ts
# The style desks' open-data sections: the API contract (types and the desk list; it imports nothing).
COPY src/live/styleApi.ts /app/src/live/styleApi.ts
# The Video desk's API contract (types and a few pure helpers; it imports nothing).
COPY src/live/videoApi.ts /app/src/live/videoApi.ts
# The hotel search's API contract (types only).
COPY src/live/hotelsApi.ts /app/src/live/hotelsApi.ts
# Reader reviews and ratings: the API contract (types only).
COPY src/live/reviewsApi.ts /app/src/live/reviewsApi.ts
# A signed-in reader's synced habits: document shapes and joining rules (it imports nothing).
COPY src/lib/readerState.ts /app/src/lib/readerState.ts
# The masthead's desk counts and ordering rules, checked on the server too (server/src/headlines/check-desknav.ts; it imports nothing).
COPY src/lib/deskNav.ts /app/src/lib/deskNav.ts
# The arithmetic of readership measurement, shared with the analytics check (server/src/analytics/check.ts)
COPY src/lib/trackCore.ts /app/src/lib/trackCore.ts
RUN npm run typecheck && npm run build && npm prune --omit=dev

# ---------- 3. The image that runs ----------
# nginx as a normal (non-root) user, plus Node for the API role. 1.28 is nginx's maintained stable
# line (1.27 no longer gets fixes). The tag is followed, not a fixed digest, so every deploy picks
# up the base image's security updates; `apk upgrade` does the same for packages released since.
FROM nginxinc/nginx-unprivileged:1.28-alpine
USER root
RUN apk upgrade --no-cache \
 && apk add --no-cache nodejs \
 && mkdir -p /etc/nginx/templates /opt/mirroractu/api \
 && chown -R 101:101 /etc/nginx/templates

COPY --from=web-build /app/dist-site  /usr/share/nginx/site
COPY --from=web-build /app/dist-admin /usr/share/nginx/admin
COPY deploy/nginx.site.conf.template deploy/nginx.admin.conf.template /opt/mirroractu/
COPY --from=api-build /app/server/dist         /opt/mirroractu/api/dist
COPY --from=api-build /app/server/node_modules /opt/mirroractu/api/node_modules
COPY server/package.json                       /opt/mirroractu/api/package.json
COPY server/migrations                         /opt/mirroractu/api/migrations
COPY deploy/start.sh /start.sh
# Nothing the readers download may point back at source code: no source maps in the built sites.
RUN chmod 0755 /start.sh \
 && if find /usr/share/nginx /opt/mirroractu/api/dist -name '*.map' | grep -q .; then echo 'Source maps found in the image' >&2; exit 1; fi
USER 101

# APP_TARGET picks the role. API_UPSTREAM is where the two websites send /api/ requests.
ENV APP_TARGET=site \
    NODE_ENV=production \
    API_UPSTREAM=http://api:4000 \
    ADMIN_GATEWAY_KEY="" \
    NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
    NGINX_ENVSUBST_FILTER="^(PORT|API_UPSTREAM|ADMIN_GATEWAY_KEY|WEB_ROOT|NGINX_LOCAL_RESOLVERS)$"

EXPOSE 8080 4000
# /healthz answers in every role.
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD sh -c 'case "$APP_TARGET" in api) p=${PORT:-4000};; *) p=${PORT:-8080};; esac; wget -q -O /dev/null http://127.0.0.1:$p/healthz' || exit 1
ENTRYPOINT ["/start.sh"]
