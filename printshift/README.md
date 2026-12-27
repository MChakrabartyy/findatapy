# Printshift

Compare two versions of the same price file or company filing. Printshift shows which numbers moved, names the likely cause, and shows what the change does to your results.

One example: a two-year Apple price file has 506 closing prices and their adjusted versions. 500 of them differ. Printshift traces all 500 to eight dividends, with the right dates and amounts.

## What is in it

- **Website.** Compares CSV files in the browser, so they are not uploaded unless you share a report. It also shows how 45 US companies changed their reported figures, from SEC filings.
- **API.** Comparisons, saved versions, "what did I hold on this date", and company figures as they stood on a past date.
- **MCP server.** The same features as nine tools for AI assistants, at `/mcp`.

## Run it

Needs Node 22.13 or later.

```
npm ci
npm run build
npm start          # http://localhost:8787, with a SQLite file in ./local
```

`npx wrangler dev` runs the Cloudflare version instead, after `npm run build`.

| Setting | Use |
| --- | --- |
| `PORT`, `DATABASE_PATH` | Where the Node version listens and stores its data |
| `VISITOR_HEADER` | The header your host writes the visitor's address to. Leave it unset if there is no proxy, because visitors can forge it |
| `SEC_CONTACT` | Optional contact sent to the SEC with each request |

There are no secret keys to set, and no paid service is called.

## How it is built

| Folder | Holds |
| --- | --- |
| `src/engine` | Reads CSVs, compares versions and names causes. No dependencies, so the browser, the API and the MCP server share it |
| `src/server` | API, MCP server, storage, SEC source and limits |
| `src/worker.ts` | Cloudflare host: static files, and one Durable Object with SQLite for the API |
| `src/node.ts` | Node host, for running it anywhere else |
| `web` | The website |

A Cloudflare free Worker may compute for 10 ms per request, which is too little for a long file. The Worker therefore only checks the rate limit and passes API calls to the Durable Object.

## Limits that keep it free

Every API and MCP request counts against a per-minute limit and a daily limit for each visitor, and a daily limit for everyone together. Saves and new libraries have lower limits, and saving stops when storage passes 750 MB. The numbers are in `src/server/limits.ts`. Past a limit the service refuses and never charges.

## Tests

```
npm test               # engine, API, MCP server and abuse cases
npm run measure        # hides known changes in 1,000 generated files and counts what is found
npm run test:browser   # walks the site on a desktop and a phone, with a server running
```

`data/accuracy.json` holds the last measurement. `scripts/filings-study.ts` rebuilds the company filings study from live SEC data.

## Credits

Printshift began in a fork of [findatapy](https://github.com/cuemacro/findatapy) by Cuemacro. Licensed under Apache 2.0.
