FROM node:22-alpine

WORKDIR /app

COPY package.json server.mjs ./
COPY public ./public

ENV NODE_ENV=production
ENV PORT=3780
ENV HOST=0.0.0.0

EXPOSE 3780

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3780/api/health || exit 1

CMD ["node", "server.mjs"]
