# Imagen única para API y worker (demo en Azure). Se elige el proceso con el comando del contenedor.
FROM node:22-slim
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
# prisma generate lee la URL de la configuración; en la construcción no se conecta.
RUN DATABASE_OWNER_URL=postgresql://build@localhost/build SHADOW_DATABASE_URL=postgresql://build@localhost/build \
    pnpm turbo run build --env-mode=loose --filter=@dental/api --filter=@dental/worker
ENV NODE_ENV=production
CMD ["node", "apps/api/dist/main.js"]
