FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node *.js *.mjs *.css index.html package.json ./
RUN npm run build
USER node
ENV PORT=10000
EXPOSE 10000
CMD ["node", "market-server.mjs", "--public"]
