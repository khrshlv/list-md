FROM node:24-bookworm-slim
WORKDIR /app
COPY server/ ./
ENV LIST_REQUIRE_VOLUME=1 LIST_CONTAINER=1 HOST=0.0.0.0 PORT=3000 DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
