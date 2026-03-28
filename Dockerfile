FROM node:20-slim

WORKDIR /app

# Copiar package.json e instalar dependências
COPY package.json ./
RUN npm install --production

# Copiar código
COPY . .

# Criar diretório de dados
RUN mkdir -p data

EXPOSE 3000

CMD ["node", "src/index.js"]
