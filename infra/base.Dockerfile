FROM public.ecr.aws/docker/library/node:22-bookworm
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers NEXT_TELEMETRY_DISABLED=1
COPY package.json /tmp/manifest.json
RUN npx --yes "playwright@$(node -p "require('/tmp/manifest.json').devDependencies.playwright")" install chromium --only-shell --with-deps \
    && chmod -R a+rX /opt/browsers && rm -rf /var/lib/apt/lists/* /root/.npm
COPY packages/renderer/src/cardconjurer/pin.ts /tmp/pin.ts
RUN set -eu; repo=$(sed -n "s/.*repo: '\([^']*\)'.*/\1/p" /tmp/pin.ts); \
    sha=$(sed -n "s/.*sha: '\([a-f0-9]*\)'.*/\1/p" /tmp/pin.ts); \
    git init -q /opt/cc && cd /opt/cc && git remote add origin "$repo" && \
    git config remote.origin.promisor true && git config remote.origin.partialclonefilter blob:none && \
    git sparse-checkout init --cone && \
    git sparse-checkout set creator css fonts js img/frames/m15 img/frames/adventure img/frames/planeswalker img/frames/modal img/frames/token img/manaSymbols img/setSymbols img/watermarks && \
    git fetch --depth 1 --filter=blob:none origin "$sha" && git checkout --quiet FETCH_HEAD && \
    test "$(git rev-parse HEAD)" = "$sha" && rm -rf /opt/cc/.git
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:1.1.0 /lambda-adapter /opt/extensions/lambda-adapter
