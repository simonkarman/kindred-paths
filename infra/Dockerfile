FROM pilot-base
WORKDIR /app
COPY infra/extra-frames/ /opt/cc/
COPY . .
ENV HUSKY=0 NEXT_PUBLIC_KP_HOSTED=1 KP_CARDCONJURER_PATH=/opt/cc
RUN npm ci --no-fund --no-audit && npm run build \
    && node infra/runtime/seed.mjs /app/seed.json \
    && node_modules/.bin/esbuild infra/runtime/gallery.jsx --bundle --jsx=automatic --minify --outfile=infra/runtime/gallery.js \
    && cat apps/web/src/components/search-input.css apps/web/src/components/card-skeleton.css >> infra/runtime/gallery.css \
    && rm -rf apps/web/.next/cache /root/.npm
ENV NODE_ENV=production HOME=/tmp PORT=8080 AWS_LWA_PORT=8080 AWS_LWA_READINESS_CHECK_PATH=/health AWS_LWA_ASYNC_INIT=true
CMD ["node", "infra/runtime/server.mjs"]
