FROM node:20-alpine AS build

WORKDIR /app

ARG VITE_API_URL=http://localhost:3000
ARG VITE_LIXEDIN_UI_URL=http://localhost:4002
ARG VITE_RAZORPAY_KEY_ID=

ENV VITE_API_URL=${VITE_API_URL}
ENV VITE_LIXEDIN_UI_URL=${VITE_LIXEDIN_UI_URL}
ENV VITE_RAZORPAY_KEY_ID=${VITE_RAZORPAY_KEY_ID}

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM nginx:1.27-alpine

COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 5173
