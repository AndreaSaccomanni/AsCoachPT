# AsCoachPT — Alessandro Saccomanni Personal Trainer

Sito di gestione appuntamenti e contenuti del personal trainer Alessandro Saccomanni.
Applicazione **Blazor Web App (.NET 10)** con **MudBlazor**, database **PostgreSQL** in
produzione (SQLite in locale come fallback), deploy su **Render** tramite Docker.

La repository React/Spring originale (`FRONT_END-CAPSTONE` + `CAPSTONE`) resta invariata.

---

## 1. Funzionalità

### Area pubblica
- Home con hero a tutta pagina, sfondo 3D interattivo, servizi, “Chi sono”, contatti e footer.
- Sezione servizi editoriale a righe numerate, con immagine, descrizione e dettagli in dialogo.
- Pagina indirizzi con schede in stile “mappa + dettagli”; Google Maps parte solo su clic o dopo consenso.
- Prenotazione online con calendario, orari disponibili e selezione dello studio.
- Registrazione con nome, cognome, data di nascita, email, telefono e password.
- Login con **email** (lo username storico resta come fallback temporaneo).
- Recupero password tramite link email monouso.
- Login con Google per account **già registrati** e con **email Google verificata**.
- Modulo contatti essenziale: nome, email e messaggio, con link all’informativa privacy.
- Banner cookie con X / Solo necessari / Accetta tutti e preferenze riapribili dal footer.
- Pagina `/privacy` con informativa privacy, cookie e contenuti esterni.

### Area autenticata
- Prenotazioni future dell’utente.
- Cambio password dalla navbar.
- Logout manuale e logout automatico.

### Area staff (`ADMIN`, `PERSONAL_TRAINER`)
- Elenco utenti con telefono, ruolo, stato e azioni.
- Creazione/modifica utenti.
- Reimpostazione password tramite link monouso.
- Gestione indirizzi/studi: creazione, modifica, abilitazione/disabilitazione, eliminazione.
- Gestione prenotazioni: modifica ed eliminazione.
- Notifiche in-app quando un utente modifica o annulla una prenotazione.
- Il Personal Trainer può reimpostare la password solo degli utenti `USER`; l’Admin può
  reimpostarla a tutti.

---

## 2. Struttura della soluzione

```
AsCoachPT.sln
AsCoachPT.Domain/          Entità: Utente, Indirizzo, Servizio, Prenotazione, NotificaPrenotazione
AsCoachPT.Application/     Modelli, interfacce repository, servizi applicativi
AsCoachPT.Infrastructure/  EF Core, repository, email SMTP/Resend, BCrypt, DI
AsCoachPT.UI/              Blazor, MudBlazor, pagine, cookie auth, asset, JS/CSS
Dockerfile                 immagine di produzione
render.yaml                blueprint Render: database PostgreSQL + web service
.github/workflows/         deploy automatico su Render da main
```

Direzione delle dipendenze: `UI → Application → Domain`; `Infrastructure` implementa le
interfacce di Application ed è registrata con `AddInfrastructure(configuration)`.

### Servizi principali

| Servizio | Responsabilità |
|---|---|
| `UtenteService` | Registrazione, credenziali, profilo, ruoli |
| `PasswordResetService` | Token monouso, reset, cambio password |
| `PrenotazioneService` | Creazione/modifica/annullamento, disponibilità, email e notifiche staff |
| `IndirizzoService` | Studi, giorni di ricevimento, attivazione/disattivazione |
| `ServizioService` | Catalogo servizi |
| `ContattiService` | Modulo contatti |
| `SmtpEmailSender` | Invio SMTP (Gmail/MailKit) |
| `ResendEmailSender` | Invio HTTP tramite Resend |
| `BcryptPasswordHasher` | Hash e verifica password |
| `ClaimsPrincipalFactory` | Claims di identità, ruolo e versione sicurezza |

### Pagine principali

| Percorso | Descrizione |
|---|---|
| `/` | Home con scena 3D interattiva |
| `/servizi` | Servizi (pagina dedicata) |
| `/chiSono` | “Chi sono” (pagina dedicata) |
| `/indirizzo` | Indirizzi e mappe pubbliche |
| `/privacy` | Informativa privacy, cookie e contenuti esterni |
| `/creaprenotazione` | Prenotazione |
| `/prenotazioni` | Prenotazioni utente/staff |
| `/gestioneIndirizzi` | Gestione studi (staff) |
| `/utenti` | Gestione utenti (staff) |
| `/login` | Login email/password e Google |
| `/registrazione` | Registrazione |
| `/password-dimenticata` | Richiesta link di reset |
| `/reimposta-password` | Impostazione nuova password tramite token |
| `/cambia-password` | Cambio password da autenticato |

---

## 3. Autenticazione e sessioni

### Login con email
- L’identificativo principale è l’**email**.
- Per compatibilità, il login accetta ancora il vecchio **username** se l’email non viene
  trovata. Questo fallback può essere rimosso quando tutti gli utenti sono migrati.
- La ricerca email è case-insensitive (`lower(email)`).
- Per i nuovi utenti l’username interno nel database viene impostato automaticamente
  all’email; la colonna resta per compatibilità e non viene mostrata nell’interfaccia.

### Cookie e durata
- Cookie `ascoach.auth`, `HttpOnly`, `SameSite=Lax`, non persistente.
- Sessione **assoluta di 30 minuti dal login**: non viene rinnovata dall’attività.
- Il client usa il cookie leggibile `ascoach.session_start` per il countdown e il logout
  automatico, poi redirige a `/login?timeout=1`.
- Il cookie di sessione sparisce alla chiusura del browser.
- Ogni avvio dell’applicazione genera un identificativo (`ClaimAvvio`): i cookie emessi
  prima di un riavvio/deploy vengono rifiutati e richiedono un nuovo login.
- Il claim `versione` viene confrontato con `VersioneSicurezza` dell’utente: cambi e reset
  password invalidano le sessioni precedenti.

### Ruoli
- `ADMIN`: accesso completo.
- `PERSONAL_TRAINER`: gestione utenti (solo utenti `USER` per i reset password),
  indirizzi e prenotazioni.
- `USER`: proprie prenotazioni e proprio profilo.

### Login Google
- Provider: `Microsoft.AspNetCore.Authentication.Google`.
- Endpoint: `/auth/google` → Google → `/signin-google` → `/auth/google/callback`.
- Accetta solo:
  - email Google **verificata** (`email_verified`);
  - email già presente in `utenti`.
- **Nessuna registrazione automatica**: un account Google non registrato viene rifiutato.
- Usa lo stesso cookie, la stessa scadenza e gli stessi claim del login tradizionale.
- Il provider viene registrato solo se `ClientId` e `ClientSecret` sono configurati; in caso
  contrario il pulsante non viene mostrato.

Configurazione Google Cloud:
- Tipo client: **Web application**.
- Redirect URI:
  - `https://ascoach.it/signin-google`
  - `http://localhost:5062/signin-google`
- Se l’app è in “Testing”, aggiungere l’account come test user o pubblicarla.

---

## 4. Password

### Password dimenticata
1. L’utente inserisce l’email in `/password-dimenticata`.
2. Se l’utente esiste, viene generato un token casuale da 32 byte.
3. Nel database viene salvato solo l’hash SHA-256 (`reset_token_hash`) e la scadenza
   (`reset_token_scadenza`, 30 minuti).
4. Il link viene inviato via email.
5. `/reimposta-password?token=...` valida il token, imposta la nuova password, cancella il
   token e incrementa `VersioneSicurezza`.
6. Il token è monouso e un nuovo token invalida il precedente.
7. La pagina risponde sempre in modo generico, per non rivelare se l’email esiste.

### Cambio password autenticato
- `/cambia-password`: password attuale + nuova password + conferma.
- Dopo il cambio la sessione viene invalidata e si viene rimandati al login.

### Reset da staff
- Menu azioni utente → “Reimposta password”.
- Genera un link valido 30 minuti e tenta l’invio email.
- Se l’email non parte, il link viene mostrato nel dialog con pulsante “Copia link”.
- Il Personal Trainer può farlo solo per utenti `USER`.

Requisiti password: minimo 8 caratteri per reset e cambio password.

---

## 5. Prenotazioni

- Calendario con giorni di ricevimento configurati per ogni studio.
- Slot a passi di 15 minuti, con durata del servizio e controlli su apertura/chiusura.
- Sabato con chiusura anticipata.
- Esclusione di domenica, date passate e sovrapposizioni.
- Gli studi disabilitati non compaiono e liberano i giorni di ricevimento.
- L’utente vede solo le proprie prenotazioni; lo staff vede tutte.

### Email automatiche
| Evento | Destinatario | Effetto |
|---|---|---|
| Registrazione | Utente | Email di benvenuto |
| Prenotazione creata | Utente | Conferma con dettagli |
| Prenotazione modificata dall’utente | Utente | Aggiornamento |
| Prenotazione annullata dall’utente | Utente | Cancellazione |
| Prenotazione modificata/annullata dall’utente | AsCoach | Avviso allo staff |
| Prenotazione modificata/annullata da Admin/PT | Utente | Solo email all’utente |

Gli avvisi staff vengono inviati a `Mail:StaffNotificationRecipient`
(`alessandrosaccomanni.pt@gmail.com`), non alle email personali dei singoli membri.

### Notifiche in-app
- Tabella `notifiche_prenotazioni`.
- Quando un utente modifica o annulla una prenotazione, viene salvato un messaggio.
- In `/prenotazioni` lo staff vede un pannello evidenziato con le notifiche non lette e il
  pulsante “Segna come lette”.
- Le notifiche non vengono create quando l’azione è fatta da Admin/PT.

---

## 6. Indirizzi e mappe

- Ricerca indirizzo con suggerimenti Google durante la digitazione.
- Selezione esplicita del suggerimento, senza scelta automatica del primo risultato.
- Selezione diretta dalla mappa con marker e reverse geocoding.
- Reverse geocoding che preferisce l’indirizzo stradale più preciso (via + civico).
- Coordinate formattate con cultura invariante: con `it-IT` la virgola decimale romperebbe
  l’URL di Google Maps.
- Pagina pubblica con schede “mappa + dettagli” in stile Maddalena: griglia a 2 colonne,
  1 colonna su mobile, mappa caricata solo su clic o dopo consenso ai contenuti esterni.
- Gestione consenso mappe nella pagina pubblica affidata a Blazor (`Indirizzi.razor`):
  con consenso `all` gli iframe vengono creati dopo l’idratazione; con `necessary` restano
  i pulsanti “Mostra la mappa” e ogni clic carica solo la mappa scelta.
- Alla revoca del consenso gli iframe vengono rimossi subito e i pulsanti ripristinati;
  il consenso viene riletto a ogni navigazione verso `/indirizzo`.
- Ricerca luoghi e mappa del selettore indirizzi in area staff usano il caricamento lazy di
  Google Maps/Places solo all’apertura del dialogo.
- Abilitazione/disabilitazione studio con liberazione dei giorni di ricevimento.
- Uno studio può essere aggiunto e restare attivo anche senza giorni di ricevimento: è
  indicato come “Solo su appuntamento” e non è prenotabile online.

---

## 7. Interfaccia

### Palette e tipografia
- Colore principale: **OliveDrab `#6B8E23`** (W3Schools).
- Toni derivati: `#57731D` (hover), `#8FA94A` (chiaro), superfici `#E3E9D2` / `#F2F4E9`.
- Font: **Fraunces** (display) + **Manrope** (testo), self-hosted in `wwwroot/fonts` con
  `wwwroot/css/fonts.css`; licenze OFL incluse; nessuna richiesta a Google Fonts.
- Tema MudBlazor allineato alla palette.

### Asset e script locali
- `wwwroot/lib/` contiene Bootstrap, FontAwesome, GSAP, ScrollTrigger, Lenis e Three.js.
- `wwwroot/js/site.js` gestisce navigazione, reveal, modali, mappe staff e consenso cookie.
- `wwwroot/js/home-3d.js` gestisce la scena 3D della home.
- `wwwroot/fonts/` contiene Manrope e Fraunces con le relative licenze OFL.

### Comportamenti UI
- Hero sempre visibile interamente anche su schermi bassi; freccia e pulsanti non tagliati.
- Nome utente in navbar come chip cliccabile per il cambio password.
- Logo della navbar e link “Privacy e cookie” nel footer riportano sempre a inizio pagina,
  anche quando la destinazione è già la pagina corrente.
- Footer con soli link di navigazione Home, Indirizzi, Prenota; in basso link a
  “Privacy e cookie”, “Preferenze cookie” e P.IVA (segnaposto `----------------`).
- Tabelle con colonna Azioni per prima e menu a tre puntini.
- Dialog di creazione/modifica larghi ma con campi proporzionati (max-width dedicata).
- Servizi a righe editoriali, non card.
- Animazioni di comparsa con `IntersectionObserver` + `MutationObserver`, per non perdere
  gli elementi dopo le navigazioni Blazor.
- Home con scena 3D interattiva (nastro liquido Three.js con shader GLSL, cursore, scroll
  GSAP/ScrollTrigger e Lenis su desktop); solo in home, con fallback statico,
  `prefers-reduced-motion`, pausa quando la tab è nascosta e cleanup alla navigazione.
  Three.js viene importato solo quando la home è presente.
- Banner cookie fisso, accessibile e responsive; X e “Solo necessari” non caricano contenuti
  esterni.

---

## 8. Conformità privacy, cookie e contenuti esterni

### Dati e informativa
- Pagina `/privacy` con titolare, categorie di dati, finalità e basi giuridiche,
  destinatari, tempi di conservazione, diritti dell’interessato e sezione cookie.
- Conservazione dichiarata: log tecnici dell’hosting fino a 30 giorni; richieste dal modulo
  contatti fino a 12 mesi; account fino alla cancellazione; dati di prenotazioni ed email
  collegate fino a 24 mesi dall’ultima prestazione (salvo obblighi di legge o tutela legale).
- Dati richiesti dal modulo contatti: solo **nome**, **email** e **messaggio**.
- Titolare: Alessandro Saccomanni, Via Madonna del Prato 5, 05023 Civitella del Lago (TR),
  email `alessandrosaccomanni.pt@gmail.com`, telefono `+39 377 208 2714`.
- P.IVA: segnaposto `----------------` in `Footer.razor` e `Privacy.razor`; **va sostituito
  con la P.IVA reale prima della pubblicazione**.
- Non sono presenti analytics, pixel pubblicitari, newsletter o dati di pagamento.

### Banner cookie e consenso
- Markup in `App.razor`, logica in `wwwroot/js/site.js`.
- Scelta salvata in `sessionStorage` con chiave `ascoach_cookie_consent`
  (`{ scelta, versione }`): vale per la sessione della scheda o del browser e si azzera
  alla chiusura di scheda o browser; versione attuale `1`.
- Azioni:
  - **X** e **Solo necessari** → `necessary`: restano attivi solo i cookie tecnici;
  - **Accetta tutti** → `all`: consente il caricamento automatico dei contenuti esterni;
  - **Preferenze cookie** nel footer riapre il banner anche dopo la scelta.
- Cookie tecnici documentati in `/privacy`: `ascoach.auth`, `ascoach.session_start`,
  `ascoach.google.external` e cookie antiforgery ASP.NET Core.
- La revoca del consenso (`necessary`) notifica Blazor e rimuove gli iframe Google Maps
  già presenti nella pagina corrente.

### Contenuti esterni e font
- **Nessuna richiesta a domini esterni al primo caricamento** delle pagine pubbliche.
- Font **Manrope** e **Fraunces** self-hosted (`wwwroot/fonts`, `wwwroot/css/fonts.css`):
  nessuna richiesta a `fonts.googleapis.com` / `fonts.gstatic.com` dal sito.
- Google Maps, Places e mappe di gestione vengono caricati solo dopo clic esplicito o con
  consenso `all`; lo script Google Maps viene iniettato solo quando una funzione lo richiede.
- Dopo il consenso/clic la pagina pubblica può contattare `www.google.com`,
  `maps.gstatic.com`, `maps.googleapis.com`; l’iframe Google Maps può a sua volta caricare
  `fonts.googleapis.com` e `fonts.gstatic.com`. Non ci sono video incorporati.
- Le pagine pubbliche espongono una CSP in `Report-Only` (`Program.cs`) con `font-src 'self'`,
  `frame-src` per Google Maps e nessuna dipendenza da Google Fonts.

---

## 9. Database

Tabelle principali: `utenti`, `ruoli`, `indirizzi`, `servizi`, `prenotazioni`,
`notifiche_prenotazioni`.

### Adeguamenti automatici
`DatabaseSchema.AssicuraAsync` viene eseguito all’avvio dopo `EnsureCreated` e aggiunge in
modo idempotente le colonne/tabelle mancanti ai database esistenti:

- `utenti.telefono`
- `utenti.reset_token_hash`
- `utenti.reset_token_scadenza`
- `utenti.versione_sicurezza`
- `indirizzi.attivo`
- tabella `notifiche_prenotazioni`

Sono gestiti sia PostgreSQL (Npgsql) sia SQLite.

Seed automatici: ruoli, massaggi e consulenze iniziali se assenti.

---

## 10. Configurazione

### Connessione database
- Sviluppo: User Secrets `ConnectionStrings:Default`.
- Produzione: variabile `DATABASE_URL` fornita da Render.
- Fallback locale: SQLite `ascoachpt.db`.

```bash
dotnet user-secrets set "ConnectionStrings:Default" \
  "Host=localhost;Port=5432;Database=ascoachpt;Username=postgres;Password=***" \
  --project AsCoachPT.UI
```

### Email

Variabili/chiavi supportate:

| Chiave / variabile | Uso |
|---|---|
| `Mail:Host` / `Mail__Host` | Host SMTP (default `smtp.gmail.com`) |
| `Mail:Port` / `Mail__Port` | Porta SMTP |
| `Mail:Security` / `Mail__Security` | `StartTls`, `SslOnConnect`, `Auto`, `None` |
| `Mail:Username` / `MAIL_USERNAME` | Account SMTP |
| `Mail:Password` / `MAIL_PASSWORD` | App Password Gmail |
| `Mail:From` / `MAIL_FROM` | Mittente |
| `Mail:StaffNotificationRecipient` | Destinatario avvisi staff |
| `Resend:ApiKey` / `RESEND_API_KEY` | API key Resend |
| `Resend:From` / `RESEND_FROM` | Mittente Resend |
| `Resend:ReplyTo` / `RESEND_REPLY_TO` | Reply-To Resend |
| `Email:Provider` / `EMAIL_PROVIDER` | `Smtp`, `Resend` o automatico |

Regole di scelta del provider:
- `EMAIL_PROVIDER=Resend` → Resend (se la API key è presente).
- `EMAIL_PROVIDER=Smtp` → SMTP.
- Automatico → SMTP se username e password sono configurati; altrimenti Resend.

### Google
| Chiave / variabile | Uso |
|---|---|
| `Authentication:Google:ClientId` / `GOOGLE_CLIENT_ID` | Client ID OAuth |
| `Authentication:Google:ClientSecret` / `GOOGLE_CLIENT_SECRET` | Client Secret OAuth |

### Segreti locali
```bash
dotnet user-secrets set "Mail:Username" "alessandrosaccomanni.pt@gmail.com" --project AsCoachPT.UI
dotnet user-secrets set "Mail:Password" "<App Password Gmail>" --project AsCoachPT.UI
dotnet user-secrets set "Mail:From" "alessandrosaccomanni.pt@gmail.com" --project AsCoachPT.UI
dotnet user-secrets set "Authentication:Google:ClientId" "<client-id>" --project AsCoachPT.UI
dotnet user-secrets set "Authentication:Google:ClientSecret" "<client-secret>" --project AsCoachPT.UI
```

Non committare mai `Mail:Password`, `Resend:ApiKey` o Client Secret.

---

## 11. Avvio locale

Requisiti: .NET SDK 10, PostgreSQL locale (oppure SQLite), eventuale App Password Gmail.

Visual Studio:
1. Aprire `AsCoachPT.sln`.
2. Impostare **AsCoachPT.UI** come progetto di avvio.
3. Avviare con il profilo `http`.
4. Aprire `http://localhost:5062`.

Da CLI:

```bash
dotnet run --project AsCoachPT.UI
```

Il profilo di lancio attuale espone `http://localhost:5062`.

---

## 12. Pubblicazione

| Ramo | Uso | Deploy |
|---|---|---|
| `develop` | sviluppo e test | nessun deploy automatico |
| `main` | produzione | deploy automatico su Render |

Flusso:
1. commit su `develop`;
2. verifica locale;
3. merge `develop` → `main`;
4. push su `main`;
5. GitHub Actions `.github/workflows/deploy-render.yml` avvia il deploy Render del commit e
   ne segue lo stato fino a `live`;
6. Render ricostruisce l’immagine Docker e aggiorna `https://ascoach.it`.

Variabili Render principali:
- `ASPNETCORE_ENVIRONMENT=Production`
- `DATABASE_URL`
- `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM`
- `RESEND_API_KEY`, `RESEND_FROM`, `RESEND_REPLY_TO`
- `EMAIL_PROVIDER=Resend`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`

`render.yaml` dichiara le variabili sensibili con `sync: false`: i valori vanno impostati
nel dashboard Render, non nel repository.

### Nota importante sulle email in produzione
Render **blocca le connessioni SMTP in uscita** (testate 587 e 465: timeout). Gmail SMTP
funziona in locale ma non dal servizio Render.

Configurazione attualmente funzionante in produzione:
- `EMAIL_PROVIDER=Resend`
- mittente: `Alessandro Saccomanni <noreply@ascoach.it>`
- `Reply-To: alessandrosaccomanni.pt@gmail.com`

Per un mittente esattamente `alessandrosaccomanni.pt@gmail.com` serve un provider HTTP che
consenta la verifica del singolo mittente Gmail (Brevo/SendGrid) oppure un relay Google
Apps Script/Gmail API. Resend non accetta `gmail.com` come dominio mittente.

---

## 13. Sicurezza

- Password BCrypt.
- Token reset salvato solo come hash SHA-256, scadenza 30 minuti, monouso.
- Risposte generiche nel recupero password per evitare enumerazione utenti.
- Ruoli e autorizzazioni su pagine ed endpoint.
- Antiforgery sugli endpoint POST; controllo same-origin aggiuntivo.
- Cookie `HttpOnly`, `SameSite=Lax`, sessione assoluta.
- Invalidazione sessioni al riavvio e al cambio/reset password.
- Google login solo con email verificata e account esistente.
- Header di sicurezza (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`)
  e CSP in `Report-Only` con `font-src 'self'`: Google Maps resta consentito solo dopo
  clic/consenso, Google Fonts non è più usato.

---

## 14. Verifiche e stato

Build:

```bash
dotnet build AsCoachPT.sln
```

Non esiste ancora un progetto di test automatici; le verifiche sono state eseguite con build
e smoke test manuali su:
- registrazione e login email;
- login legacy con username;
- reset password e token monouso;
- email di benvenuto, conferma, modifica e annullamento;
- notifiche staff in-app;
- Google OAuth (client e redirect verificati);
- migrazioni database e deploy Render;
- conformità privacy/cookie/contenuti esterni.

### Verifiche conformità (27 dicembre 2026)
- `dotnet build AsCoachPT.UI/AsCoachPT.UI.csproj -c Debug --no-restore`: 0 errori, 0 avvisi.
- `node --check AsCoachPT.UI/wwwroot/js/site.js`: ok.
- Browser Chromium locale desktop/mobile:
  - home con storage pulito: 0 richieste esterne prima del consenso;
  - font serviti da `/fonts/...`;
  - banner: X / Solo necessari / Accetta tutti, scelta mantenuta ricaricando la stessa
    scheda, nuovo banner in una nuova scheda e riapertura dal footer;
  - `/privacy` completa e raggiungibile;
  - modulo contatti con soli Nome / Email / Messaggio;
  - `/indirizzo`: nessuna mappa prima di clic o consenso, revoca del consenso con ritorno ai
    pulsanti, reload con `all` senza doppio caricamento né `ERR_ABORTED`;
  - navigazione SPA home ↔ `/indirizzo` con consenso riletto correttamente;
  - mobile 390×844 senza overflow orizzontale.
- In sviluppo può comparire un 404 per
  `/_framework/dotnet-browser-tools/hot-reload-settings.json` (strumentazione hot reload),
  senza impatto sul sito.

Stato produzione attuale:
- autenticazione email: funzionante;
- Google OAuth: redirect e client validi; login reale da verificare con account Google;
- email: funzionanti via Resend da `noreply@ascoach.it` con Reply-To Gmail;
- invio diretto da Gmail in produzione: bloccato dal limite SMTP di Render;
- conformità privacy/cookie/font self-hosted: implementata e verificata in locale, in attesa di deploy;
- P.IVA: segnaposto `----------------` da sostituire prima della pubblicazione.
