FROM node:24-alpine
WORKDIR /app
COPY data ./data
COPY *.mjs index.html ./
RUN mkdir /data && chown node /data
USER node
ENV HOST=0.0.0.0 PORT=3000 DB=/data/genie.sqlite
VOLUME /data
EXPOSE 3000
CMD ["node","server.mjs"]

