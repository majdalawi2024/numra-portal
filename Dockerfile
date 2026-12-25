FROM node:22-slim
WORKDIR /app
COPY package.json server.js ./
COPY lib ./lib
COPY public ./public
RUN mkdir /data && chown node /data
ENV DATA_DIR=/data TRUST_PROXY=1
USER node
VOLUME /data
EXPOSE 5000
CMD ["npm", "start"]
