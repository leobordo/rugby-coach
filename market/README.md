# Market degli esercizi (Google Apps Script)

Web app che fa da catalogo condiviso degli esercizi tra allenatori. Gira come Google Apps Script nell'account del proprietario e salva tutto nel suo Drive, nella cartella `Rugby Coach Market (non modificare)`:

- `catalogo.json`: elenco pubblico (metadati e miniature piccole);
- `registro.json`: chi ha pubblicato cosa e quando (privato, l'email non viene mai esposta);
- `mipiace.json`: chi ha messo "mi piace" a cosa (privato; fuori si vedono solo i numeri);
- `esercizi/<id>.json`: esercizio completo.

## File

- `core.gs`: logica pura (validazione, catalogo, ricerca, verifica dell'accesso), testata con Node in `tests/market.test.mjs`;
- `Code.gs`: web app (`doGet`/`doPost`) e accesso a Drive, testata con servizi simulati in `tests/market-webapp.test.mjs`;
- `appsscript.json`: manifest (fuso orario, permessi, impostazioni della web app).

## API

| Richiesta | Risposta |
|---|---|
| `GET ?action=list&q=&cat=&offset=&limit=&sort=` | `{ ok, total, offset, items }` con `likes` per voce; `sort=top` (predefinito) più "mi piace" prima, `sort=new` più recenti prima; al massimo 48 per pagina |
| `GET ?action=get&id=` | `{ ok, item, likes }` con l'esercizio completo |
| `POST {"action":"publish","token","exercise","listThumb"}` | `{ ok, id }` |
| `POST {"action":"delete","token","id"}` | `{ ok }`, solo amministratore |
| `POST {"action":"me","token"}` | `{ ok, name, isAdmin }` |
| `POST {"action":"like","token","id","like":true\|false}` | `{ ok, liked, likes }` (uno per allenatore, idempotente; 300 al giorno) |
| `POST {"action":"myLikes","token"}` | `{ ok, ids }` esercizi a cui l'allenatore ha messo "mi piace" |

Le POST usano `Content-Type: text/plain` per evitare il preflight CORS. `token` è il token di accesso Google dell'app: lo script controlla con `tokeninfo` che sia stato emesso per il Client ID di Rugby Coach e ricava nome ed email da Drive (`about.get`), quindi nessuno può pubblicare a nome di un altro. Limiti: 30 pubblicazioni al giorno per allenatore, dimensioni massime per testi, disegno e miniature; la GIF animata non viene salvata.

## Pubblicazione

1. Nuovo progetto su script.google.com, incolla `core.gs` e `Code.gs` (anche concatenati in un solo file).
2. Esegui `setup` una volta e autorizza.
3. Esegui il deployment → Nuovo deployment → Applicazione web, Esegui come: Me, Chi ha accesso: Chiunque.
4. Per aggiornare il codice: Gestisci deployment → modifica → Nuova versione (l'URL resta lo stesso).

URL attuale: `https://script.google.com/macros/s/AKfycbyKyraAbPpiyckX0eBUTroeDrudURAKE2ovdbwWo9kFHp3fvP9Ah092bEwEpfyiTqPE/exec`
