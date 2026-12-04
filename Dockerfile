# Stage 1: Build React + Vite + Tailwind v4 frontend
FROM node:20-slim AS frontend-builder
WORKDIR /frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/index.html frontend/vite.config.js ./
COPY frontend/src ./src
RUN npm run build

# Stage 2: Run FastAPI + serve compiled frontend on a single origin
FROM python:3.11-slim
WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY main.py matcher.py eval.py ./
COPY data/ ./data/
COPY --from=frontend-builder /frontend/dist ./frontend/dist
RUN chmod -R 777 /app/data

EXPOSE 7860
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-7860}"]
