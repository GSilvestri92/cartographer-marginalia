# cartographer-marginalia

Plugin per [Cartographer](https://github.com/BeppeTemp/cartographer): collega la KB alle revisioni su [Artifact Server](https://github.com/plannotator/artifact-server). I *marginalia* sono le note a margine di una mappa.

**Stato: 0.2.0**, provata su un Artifact Server locale e una KB temporanea.

| Skill | Cosa fa |
|---|---|
| `review-to-kb` | Trasforma i commenti di una revisione in una Decision, o nella modifica della pagina che possiede l'argomento |
| `marginalia-setup` | Installa Artifact Server su questo computer, o collega quello del team, dopo il consenso dell'utente |
| `kb-to-review` | Pubblica pagine della KB come HTML da commentare e trasforma i commenti in correzioni proposte |

Il plugin non dichiara permessi e non ha hook, script Starlark o tool propri: lavora l'agente, con i due server MCP. Niente viene pubblicato o scritto nella KB prima del consenso dell'utente.

## Requisiti

- Cartographer 0.33.0 o successivo, con il client collegato.
- Node.js 24.12 o successivo.
- Artifact Server 0.2.0: lo installa `marginalia-setup`.

## Installazione

Il manifest è in `plugin/`, quindi si installa dalla cartella di un clone:

```powershell
cartographer plugin install ./plugin
```

```powershell
cartographer plugin show marginalia --files
```

```powershell
cartographer plugin approve marginalia
```

```powershell
cartographer sync
```

Poi, in una nuova sessione dell'agente, chiedi «configura Marginalia». L'agente mostra cosa scaricherà e dove, e procede solo dopo il tuo sì. Artifact Server non è una dipendenza nel manifest perché `depends` accetta solo altri plugin e l'installazione di un plugin non esegue programmi.

Per togliere tutto, chiedi «rimuovi Artifact Server» prima di rimuovere il plugin. Le pagine pubblicate e i commenti restano in `~/.artifact-server`.

## Documentazione

- [Specifica](docs/spec.md): requisiti, vincoli verificati, cosa resta da provare.
- [AGENTS.md](AGENTS.md): regole e comandi per gli agenti (`CLAUDE.md` lo importa).

## Licenza

[MIT](LICENSE).
