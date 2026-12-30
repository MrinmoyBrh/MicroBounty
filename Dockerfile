#--------------------Stage 1: Build Dependencies -----------------
FROM node:20.19-alpine AS dependencies
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

#--------------------Stage 2: Minimal Final Image ----------------
FROM node:20.19-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

# Security: Add a dedicated system group and user
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

COPY --from=dependencies /app/node_modules ./node_modules
COPY . .

# Adjust permissions
RUN chown -R appuser:appgroup /app
USER appuser

EXPOSE 5000
CMD ["node", "src/server.js"]
