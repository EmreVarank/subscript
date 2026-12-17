# Production image includes the CPU transcription worker.
FROM node:22-bookworm-slim

# Güvenlik ve çalışma dizini
WORKDIR /app

# Ortam değişkenleri
ENV NODE_ENV=production
ENV PORT=8080
ENV HF_HOME=/app/data/huggingface
ENV PATH="/opt/venv/bin:${PATH}"

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-venv ffmpeg libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN python3 -m venv /opt/venv && python -m pip install --no-cache-dir -r requirements.txt

# Bağımlılık dosyalarını kopyala
COPY package*.json ./

# Sadece üretim bağımlılıkları (sıfır bağımlılık olduğu için hızlı geçer)
RUN npm install --omit=dev --ignore-scripts

# Tüm uygulama dosyalarını kopyala
COPY . .

# Docker sağlık kontrolü ve yayın kontrol betiği bu aracı kullanır.
RUN apt-get update && apt-get install -y --no-install-recommends wget \
    && rm -rf /var/lib/apt/lists/*

# Kalıcı veri dizinini oluştur
RUN mkdir -p /app/data && chown -R node:node /app && chmod -R a+rX /app/public

# Non-root kullanıcı ile çalıştır
USER node

# Port expose
EXPOSE 8080

# Sağlık kontrolü
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:8080/healthz || exit 1

# Sunucuyu başlat
CMD ["node", "src/server.js"]
