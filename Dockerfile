# The CleanPost API. Set CLEANPOST_CHAVE to require a key.
FROM node:24-slim AS build
WORKDIR /src
RUN npm install -g pnpm@12.30.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/cleanpost ./packages/cleanpost
RUN pnpm install --frozen-lockfile --filter . --filter oryns-cleanpost \
  && pnpm --filter oryns-cleanpost pack --out /cleanpost.tgz

FROM node:24-slim
ENV NODE_ENV=production
COPY --from=build /cleanpost.tgz /tmp/
RUN npm install -g --ignore-scripts /tmp/cleanpost.tgz && rm /tmp/cleanpost.tgz && npm cache clean --force
USER node
EXPOSE 4170
HEALTHCHECK --interval=30s --timeout=5s CMD ["node", "-e", "fetch('http://localhost:4170/v1/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["cleanpost", "servir", "--endereco", "0.0.0.0"]
