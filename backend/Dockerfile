FROM node:22-alpine AS builder
RUN apk add --no-cache openssl
WORKDIR /app
COPY backend/package*.json ./backend/
COPY database ./database
WORKDIR /app/backend
RUN npm ci
COPY backend ./
RUN ln -sfn /app/backend/node_modules /app/database/node_modules && npx prisma generate --schema=../database/prisma/schema.prisma
RUN npm run build

FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /app/backend
ENV NODE_ENV=production
COPY --from=builder /app/backend/node_modules ./node_modules
COPY --from=builder /app/backend/dist ./dist
COPY --from=builder /app/database ../database
EXPOSE 4000
CMD ["node", "dist/src/main.js"]
