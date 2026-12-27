FROM node:20-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

ARG VITE_LENS_UI_URL=http://localhost:5173
ARG VITE_LIXEDIN_API_URL=

ENV VITE_LENS_UI_URL=${VITE_LENS_UI_URL}
ENV VITE_LIXEDIN_API_URL=${VITE_LIXEDIN_API_URL}

COPY . .
RUN npm run build

FROM nginx:1.27-alpine

ENV LIXEDIN_API_PROXY_TARGET=http://lixedin_api:4001

COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 4002
