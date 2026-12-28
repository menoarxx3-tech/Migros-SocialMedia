# MIGROS AI HUB

Platformë lokale për shitje, marketing, rrjete sociale, stok dhe asistencë me AI, për kompani FMCG. Punon në kompjuterin tuaj; të dhënat ruhen në SQLite dhe nuk dërgohen askund pa lidhur ju një ofrues AI ose një rrjet social.

![Përmbledhja](docs/images/pasqyra.png)

## Instalimi në Windows 10/11

1. Instaloni **Node.js 22.13 ose më të ri** (versioni LTS) nga <https://nodejs.org>.
2. Shkarkoni projektin (**Code → Download ZIP**) dhe shpaketojeni, p.sh. në `D:\MigrosAIHub`.
3. Klikoni dy herë **`start.bat`**. Herën e parë instalon varësitë (kërkon internet), pastaj hap `http://localhost:3000`.
4. Krijoni llogarinë e administratorit. Nuk ka fjalëkalim të parazgjedhur.

Me terminal, në çdo sistem:

```bash
npm install
```

```bash
npm start
```

`npm run dev` rinis serverin pas çdo ndryshimi në kod. `npm test` ekzekuton testet.

## Hapat e parë

Aplikacioni hapet me **të dhëna shembull**, të shënuara qartë. Për të dhënat tuaja:

1. **Qendra lokale e të dhënave → Importo të dhëna**: zgjidhni një skedar Excel ose CSV. Kolonat njihen automatikisht (shqip dhe anglisht) dhe mund t'i korrigjoni. Skedarët provë janë te `samples/`.
2. **Ruajtja dhe mënyra e të dhënave → Kalo te të dhënat e kompanisë**. Të dhënat shembull dhe ato reale nuk përzihen kurrë në llogaritje.

Importi i dytë i të njëjtit skedar nuk krijon dublikatë.

## Lidhja e AI

Hapni **Modelet AI dhe API → Konfiguro**, vendosni çelësin, pastaj **Testo**. Një ofrues shfaqet si i lidhur vetëm pasi testi kalon.

| Ofruesi | Çelësi | Shënim |
|---|---|---|
| Ollama | nuk duhet | Falas dhe lokal. Instaloni <https://ollama.com>, pastaj `ollama pull llama3.2` |
| Groq | <https://console.groq.com/keys> | |
| Google Gemini | <https://aistudio.google.com/apikey> | Edhe imazhe |
| Hugging Face | <https://huggingface.co/settings/tokens> | Edhe imazhe |
| OpenAI | <https://platform.openai.com/api-keys> | Edhe imazhe. Abonimi ChatGPT nuk e përfshin API-në |
| I personalizuar | sipas shërbimit | Çdo adresë e përputhshme me OpenAI (LM Studio, vLLM, OpenRouter…) |

- Emrat e modeleve ndryshojnë me kohë. Butoni **Ngarko listën e modeleve** merr ata që ofron llogaria juaj.
- Mund të caktoni model të ndryshëm për çdo detyrë dhe deri në dy ofrues rezervë.
- Kostoja vlerësohet vetëm nëse shkruani çmimet e ofruesit.
- **Pa AI** punojnë gjithsesi panelet, parashikimet, raportet, përgjigjet për pyetjet standarde dhe shabllonet e përmbajtjes. Rezultatet shënohen "Llogaritur lokalisht" ose "Shabllon".
- **ChatGPT:** chatgpt.com e bllokon shfaqjen brenda faqeve të tjera, prandaj butoni e hap në skedë të re.

## Lidhja e rrjeteve sociale

Te **Rrjetet sociale → Llogaritë** çdo platformë kërkon një aplikacion nga portali i vet zyrtar. Kopjoni atje adresën e ridrejtimit që tregon ekrani dhe vendosni Client ID e Secret.

| Platforma | Statistika dhe komente | Publikim | Kërkesat |
|---|---|---|---|
| Facebook + Instagram | po | tekst në Facebook | <https://developers.facebook.com>. Për llogari jashtë aplikacionit duhet App Review |
| YouTube | po | manual | <https://console.cloud.google.com>, YouTube Data API v3 |
| LinkedIn | po | tekst | <https://developer.linkedin.com>, Community Management API (me miratim) |
| TikTok | statistika | manual | <https://developers.tiktok.com>, vetëm adresë `https` |

Pa këto lidhje mund të importoni statistikat nga Excel/CSV. Messenger dhe Instagram Direct kërkojnë edhe një adresë publike https (p.sh. tunel) për `/webhooks/meta`; shtojeni te `ALLOWED_HOSTS`.

## Video dhe Python (opsionale)

- **Video:** skenarët dhe storyboard-et punojnë gjithmonë. Skedarët video kërkojnë Replicate ose shërbimin tuaj HTTP (`POST {prompt,duration,model} → {id}`, `GET /{id} → {status,url}`).
- **Parashikim SARIMA:** instaloni Python 3, pastaj:

```bash
pip install -r python/requirements.txt
```

## Modulet

Përmbledhja · Asistenti AI · Studio e marketingut (tekst, imazhe, video, kalendar, bibliotekë) · Rrjetet sociale · Fushatat dhe testet A/B · Mbështetja e klientëve · KPI dhe BI · Shitjet · Produktet · Stoku dhe parashikimi · Konkurrenca · Raportet (PDF, XLSX, CSV, JSON) · Automatizimet · Modelet AI · Qendra e të dhënave · Cilësimet

Disa rregulla të llogaritjes:

- **Anomalitë** tregojnë të dhëna përkatëse dhe hipoteza, jo shkaqe të vërtetuara.
- **Testet A/B** japin përfundim vetëm kur mostra mjafton (test z me korrigjim Bonferroni).
- **Parashikimi** krahason metodat mbi javët e kaluara dhe tregon gabimin mesatar.
- **Çmimet e konkurrentëve** lexohen vetëm nga të dhëna të strukturuara publike dhe sipas robots.txt.

## Ruajtja dhe siguria

```
storage/   database/  excel/  uploads/  exports/  backups/  logs/  config/
.local/    çelësi i enkriptimit (jashtë kopjeve rezervë)
```

- Dosja e ruajtjes ndryshohet te **Ruajtja dhe mënyra e të dhënave** ose me `STORAGE_ROOT` në `.env`.
- Çelësat API enkriptohen me AES-256-GCM dhe nuk i kthehen shfletuesit. **Ruani veçmas një kopje të `.local/master.key`**: pa të, çelësat e ruajtur në një kopje rezervë nuk hapen në kompjuter tjetër.
- Fjalëkalimet ruhen si scrypt. Ka role, mbrojtje CSRF, CSP dhe kufizim përpjekjesh për hyrje.
- Serveri dëgjon vetëm në `127.0.0.1`. Për ta hapur në rrjet ndryshoni `HOST` dhe `ALLOWED_HOSTS`, dhe vendosni përpara një proxy me HTTPS.
- Excel është kopje e redaktueshme; burimi i të dhënave është SQLite.
- Automatizimet ekzekutohen vetëm kur aplikacioni është i hapur.

## Struktura

```
server.js            nisja
src/controllers      kërkesat HTTP            src/routes       rrugët dhe lejet
src/services         logjika sipas modulit    src/middleware   hyrja, siguria, gabimet
src/models           skema dhe të dhënat demo src/jobs         punët periodike
views/               faqet EJS dhe partials   public/          CSS, JS, imazhe
locales/             sq.json, en.json         samples/         skedarë provë për import
test/                testet                   python/          parashikimi SARIMA
```

- **Ofrues i ri AI:** adapter te `src/services/ai/providers` dhe regjistrim te `registry.js`.
- **Rrjet i ri social:** adapter te `src/services/social/adapters`.
- **Përkthimi:** teksti anglisht është çelësi; `node scripts/check-i18n.js` tregon ç'mungon në shqip.

## Çfarë është provuar

`npm test` nis aplikacionin me ruajtje të përkohshme dhe provon hyrjen, të gjitha faqet, importin, Excel-in, kopjet rezervë, raportet, automatizimet, rolet dhe bisedën e klientëve. Ofruesit AI provohen kundrejt një **serveri imitues**, jo me llogari reale. Lidhjet me rrjetet sociale dhe `start.bat` nuk janë provuar ende me llogari reale, përkatësisht në Windows.

## Probleme të shpeshta

- **Porti 3000 është i zënë:** ndryshoni `PORT` në `.env`.
- **Harrova fjalëkalimin:** një administrator tjetër mund ta ndryshojë te Cilësimet → Përdoruesit.
- **Excel nuk përditësohet:** mbylleni skedarin në Excel dhe provoni përsëri.
