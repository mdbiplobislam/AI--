# AI Sales Agent: setup guide

Bangla AI sales agent, ek server-e onek dokan. Kono npm package lage na, shudhu Node.js 22.13 ba notun.

## 1. Chalu kora

Dorkar: Node.js app chole emon hosting (Hostinger Node.js/VPS, Railway, Render ba nijer server) ebong HTTPS domain. Sadharon PHP-only shared hosting ba Vercel-e cholbe na, karon data ekta file database-e thake.

1. Zip-er file gulo hosting-e upload korun. Start command: `node server.js`
2. `.env.example` dekhe Environment variables bosan.
3. `DATA_DIR` app folder-er baire din. Sob dokan, order o chat okhane thake. App update korleo jeno na mochhe.
4. `https://apnar-domain/panel` e jan. Username `admin`, password `ADMIN_PASSWORD` e ja diyechen.

Computer-e age dekhte chaile: folder-e `node server.js` chalan, tarpor `http://localhost:3000`. Password terminal-e ashbe.

## 2. Website add

Panel > কানেকশন > আপনার ওয়েবসাইট theke code copy kore website-er `</body>` er age bosan. WordPress-e Elementor Custom Code ba header/footer plugin-e bosalei hoy.

## 3. Facebook o Instagram add

1. developers.facebook.com e ekta Meta App khulun, Messenger use case din.
2. Panel > প্ল্যাটফর্ম সেটিং e App Secret bosan. Okhanei Callback URL o Verify Token paben.
3. Meta App-er Webhooks-e oi duita bosan.
   - Page: `messages`, `messaging_postbacks`, `message_echoes`, `messaging_referrals`, `feed`
   - Instagram: `messages`, `messaging_postbacks`
4. App theke Page Access Token niye Panel > কানেকশন e bosan. Page-er sathe jukto Instagram nije theke ashe.

Permission: `pages_messaging`, `pages_manage_metadata`, `pages_read_engagement`, `pages_manage_engagement`, `instagram_basic`, `instagram_manage_messages`.

Meta-r niyom: shudhu nijer page hole App Review lage na. Onno client-er page chalate Advanced Access, App Review o Business Verification lage.

## 4. WhatsApp add

Meta App-e WhatsApp product add korun. Phone number ID o permanent token Panel > কানেকশন e bosan. Webhook URL ekta-i, field: `messages`.

## 5. Telegram add

@BotFather e `/newbot` likhe token nin, Panel-e bosan. Tarpor panel-e dekhano `/link` code bot-ke pathale order-er khobor apnar phone-e ashbe.

## 6. Asol AI chalu

Key chhara demo mode chole: niyom-bhittik uttor, dam, delivery, order neya. Lomba kothopokothon, chhobi bojha ityadir jonno Panel > প্ল্যাটফর্ম সেটিং > AI te Claude ba OpenAI-dhoroner API key bosan. API-r khoroch alada, provider-ke dite hoy. Voice bujhte OpenAI-dhoroner API o transcription model lage; na hole voice ele panel-e "মানুষ দরকার" dekhabe.

## 7. Chalur age checklist

- Admin password bodlan
- Brand name, phone, social link, package-er dam o bKash/Nagad number bosan (প্ল্যাটফর্ম সেটিং)
- Nomuna product muche nijer product din
- Delivery area o charge thik korun (default Dhaka-bhittik)
- Panel-er test chat-e 10-15 ta proshno kore dekhun
- Ekta choto asol order diye courier booking test korun
- `DATA_DIR` folder-er protidin backup rakhun

## Test

`npm test` puro system chaliye dekhe. Meta, Telegram, courier o AI-r jaygay nokol server babohar kore, asol account-e kichu pathay na.
