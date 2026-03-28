# 🎓 Gestor de Estudos CS — Bot Telegram

Bot de estudos para concursos de **Magistratura** via Telegram.
Produto da **Cadernos Sistematizados**.

## ✨ Funcionalidades

- **Quiz Diagnóstico** — avalia conhecimento com questões reais dos cadernos
- **Plano de Estudo Personalizado** — baseado no diagnóstico e horas disponíveis
- **Relatório Semanal** — progresso por disciplina
- **Lembretes Automáticos** — estudo diário e reengajamento
- **Admin API** — gerenciamento de questões e alunos

## 🚀 Deploy Rápido (Railway)

### 1. Criar bot no Telegram
1. Abra o Telegram e converse com [@BotFather](https://t.me/BotFather)
2. Envie `/newbot`
3. Escolha um nome (ex: "Gestor Estudos CS")
4. Escolha um username (ex: `gestor_estudos_cs_bot`)
5. Copie o **token** que o BotFather vai fornecer

### 2. Subir para o GitHub
```bash
cd bot-whatsapp-cs
git init
git add .
git commit -m "Bot Gestor de Estudos CS v2.0 (Telegram)"
git remote add origin https://github.com/SEU-USUARIO/bot-telegram-cs.git
git branch -M main
git push -u origin main
```

### 3. Deploy no Railway
1. Acesse [railway.com](https://railway.com)
2. Login com GitHub
3. "New Project" → "Deploy from GitHub repo"
4. Selecione o repositório
5. Vá em **Variables** e adicione:
   - `TELEGRAM_BOT_TOKEN` = token do BotFather
   - `ADMIN_KEY` = uma senha forte para admin
6. Vá em **Settings → Networking → Generate Domain**
7. Acesse `https://SUA-URL.up.railway.app/setup-webhook` no navegador
8. Pronto! O webhook será configurado automaticamente

### 4. Testar
Abra o Telegram e envie "oi" para seu bot!

## 💰 Custos

| Item | Custo |
|------|-------|
| Telegram Bot API | **GRÁTIS** (sem limites!) |
| Railway (Hobby) | ~US$ 5/mês |
| **Total** | **~R$ 25/mês** |

## 🔧 Desenvolvimento Local

```bash
npm install
cp .env.example .env
# Editar .env com seu token do BotFather
npm run dev
```

Para desenvolvimento local, use [ngrok](https://ngrok.com) para expor o webhook:
```bash
ngrok http 3000
# Copie a URL HTTPS e acesse: https://SUA-URL-NGROK/setup-webhook?url=https://SUA-URL-NGROK
```

## 📁 Estrutura

```
src/
├── index.js              # Servidor Express + webhook Telegram
├── admin.js              # API administrativa
├── db/
│   ├── connection.js     # Conexão SQLite (sql.js)
│   ├── init.js           # Inicialização do banco
│   ├── schema.sql        # Schema das tabelas
│   ├── seed.js           # Dados iniciais (29 disciplinas + 30 questões)
│   └── import.js         # Importador de planilha Excel
├── services/
│   ├── telegram.js       # Cliente Telegram Bot API
│   ├── quiz.js           # Motor de quiz
│   ├── diagnostic.js     # Diagnóstico de performance
│   └── studyPlan.js      # Gerador de plano de estudos
└── flows/
    ├── handlers.js       # Roteador de mensagens
    ├── scheduler.js      # Tarefas agendadas (cron)
    └── sessionManager.js # Gerenciador de sessão
```

## 🔑 Admin API

Todas as rotas requerem header `X-Admin-Key`.

```bash
# Estatísticas gerais
curl https://SUA-URL/admin/stats -H "X-Admin-Key: SUA-CHAVE"

# Listar alunos
curl https://SUA-URL/admin/alunos -H "X-Admin-Key: SUA-CHAVE"

# Adicionar questão
curl -X POST https://SUA-URL/admin/questoes \
  -H "X-Admin-Key: SUA-CHAVE" \
  -H "Content-Type: application/json" \
  -d '{"disciplina":"PROCESSO CIVIL","tema":"Recursos","enunciado":"...","alt_a":"...","alt_b":"...","alt_c":"...","alt_d":"...","gabarito":"A"}'
```
