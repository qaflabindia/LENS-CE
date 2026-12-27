FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV LIXEDIN_API_URL=http://lixedin_api:4001
ENV MCP_TRANSPORT=stdio

CMD ["node", "dist/index.js"]
