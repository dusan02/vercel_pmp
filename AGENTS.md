# PMP — PreMarketPrice (premarketprice.com)

## Súvisiace projekty

- **StockCV** (`~/Projects/stockcv`, budúce stockcv.com, port 3011): samostatná Next.js appka, ktorá **read-only** číta PMP produkčnú DB (`better-sqlite3 readonly:true`, cesta cez `STOCKCV_DB`, na VPS `/var/www/premarketprice/prisma/data/premarket.db`). Nemá vlastnú pipeline ani secrets — PMP crony udržiavajú dáta čerstvé. Detaily v `stockcv/README.md`. Pri zmenách schémy PMP DB (rename/drop tabuliek `Ticker`, `FinancialStatement`, `AnalysisCache`, `FinnhubMetrics`, `EarningsCalendar`) skontrolovať aj `stockcv/src/lib/db.ts`.
- **GainersLosers** (`~/Desktop/Projects/gainerslosers`, gainerslosers.com, port 3012): rovnaký read-only pattern cez `GL_DB`. Movers boardy + verdict engine + `/ticker/[symbol]` + `/week`. Deploy: `ssh ... 'cd /var/www/gainerslosers && bash scripts/vps-deploy.sh'` (npm build na VPS). Data-contract check: `node scripts/check-contract.mjs` (tabuľky v `src/lib/dataContract.ts` — držať sync s GL SQL queries). Spec: `docs/gainerslosers-spec.md`.

## Deployment

- **VPS**: `root@89.185.250.213` (SSH key: `~/.ssh/id_ed25519`), app v `/var/www/premarketprice`, port 3001, PM2
- **Auto-deploy (artifact model)**: push do `main` → CI builduje `next build` (~2 min na runneri) a uploaduje `.next` ako artifact → `deploy.yml` ho stiahne, scp na VPS a `scripts/vps-activate.sh` atomicky swapne `.next` + `pm2 restart`. Na VPS sa NEBUILDUJE (~6–7 min end-to-end namiesto ~20 min)
- **Rollback**: predošlý build je v `.next.prev`; pri zlyhaní health/content checku sa vráti automaticky
- **Manuálny fallback deploy** (keď artifact pipeline zlyhá): `ssh root@89.185.250.213 'cd /var/www/premarketprice && bash scripts/vps-deploy.sh'` — builduje na VPS s `NODE_OPTIONS="--max-old-space-size=1536"` (heap cap kvôli OOM histórii)
- **Deploy mutex**: `/var/lock/pmp-deploy.lock` (flock) — druhý súbežný deploy (manuálny aj Actions) skončí namiesto race
- **NEUPRAVOVAŤ nginx.conf** — PMP config je v `/etc/nginx/sites-enabled/premarketprice.com`; nginx zdieľajú verifa.sk a earningstable.com
- Po deplloy sa nové PM2 cron appky registrujú cez `pm2 start ecosystem.config.cjs --only <name>` (restart alone nové joby nezaregistruje)

## Známe pasti

- **ISR cache-uje aj notFound/500-voľné rendery** — `catch { return null }` + `notFound()` mení transient DB chybu (napr. `prisma generate` počas aktivácie) na cache-ovanú 404. DB error má skončiť ako 500/throw, nie null→404. Rovnako sitemap: `catch→[]` v `getEligible*` produkuje cache-ovanú oklieštenú sitemap (guard v `sitemap.ts` throw-uje, aby ISR držal poslednú dobrú verziu)

- **Dátová oprava ≠ fresh stránka (PSX incident 2026-10-06)** — ISR artefakty žijú v `.next/server/app/**/*.html|.rsc|.meta` na disku a DB-only opravy (sync, repair scripty) ich neinvalidujú; deploy `.next` swap ich zmaže. Reťazec: DB → computeMetrics → Next render → ISR disk → response. On-demand purge: `POST /api/admin/cache/invalidate` s `x-admin-key` + `{"symbol":"PSX"}` (expandne na 4 page typy) alebo `{"paths":[...]}`; POST `/api/analysis/[ticker]` to robí automaticky po recompute. Nouzovo: `rm .next/server/app/<page>/<SYM>.{html,rsc,meta}` + `.segments/` dir.

- **pnpm v10 blokuje native build skripty** (better-sqlite3) → build padá na "Failed to collect page data". Server má byť na npm; `vps-deploy.sh` maže `node_modules/.pnpm` pri detekcii (one-time migration guard)
- **`pkill -f "next build"` v ssh-action skripte SA ZABÍJA** — ssh-action posiela celý skript ako argv shellu, takže literal pattern matchne vlastný shell → exit 143. Používaj bracket trick `[n]ext buil[d]` a nikdy nepíš process name do komentárov inline skriptu
- **Logo fallback: naivný `${ticker}.com` guess chytil cudzie firmy (NU incident 2026-10-06)** — `fetchFromDomain` v `logoFetcher.ts` teraz primárne používa `Ticker.websiteUrl` doménu (overená firma), curated override druhý, naivný guess len keď websiteUrl chýba. Repair `scripts/repair-domain-logos.ts` prešiel všetky stored logá s domain≠naive guess → 475 nahradených cez ticker-keyed/own-domain zdroje. **`public/logos/` sú trackované v gite — VPS disk edits sa pri deploye revertnú**, opravené súbory treba stiahnuť do repa a committnúť (urobené v `eecc8ca4`). Orphan súbory dead tickerov (SQ, GOLD, BK…) zostávajú — neservujú sa. Static webp má `Cache-Control: immutable` → browser môže držať staré logo dlho.
- **Aktivácia beží detached** (setsid+nohup → `/var/log/pmp-deploy.log`, Actions poll-uje `=== Done ===`/`ACTIVATION_FAILED`) — synchrónne ssh sa ukázalo ako nespoľahlivé: session dropne a zabije inak úspešný deploy
- `prisma db push` NIKDY s `--accept-data-loss` na produkcii
- **Production SQLite schema NIE JE Prisma-migration-tracked** — `_prisma_migrations` tabuľka na prode neexistuje (schéma sa historicky robila cez `db push`). Deployment contract pre schema zmeny: (1) additívna zmena v `schema.prisma` + `schema.postgres.prisma`, (2) migration súbor do repa ako dokumentácia, (3) na prode priamy `ALTER TABLE` cez better-sqlite3 (`busy_timeout` zvládne WAL lock). NESPOLIEHAŤ sa na `prisma migrate deploy` na VPS — zlyhá na chýbajúcej migrations tabuľke alebo DB locku. Lokálna dev DB (`prisma/dev.db`) je prázdna — `Error in Screener API` počas `next build` je env noise, nie failure.
- Sitemap aj blog majú ISR (`revalidate`) — po pridaní nových URL type over, či sitemap nie je statická
- Docs-only push: pridaj `[skip ci]` do commit message, inak spustí plný rebuild na VPS
- **`[skip ci]` pasca (incident 2026-10-17)**: `deploy.yml` gate preskočí deploy, ak head_sha CI runu ≠ aktuálny main — push `[skip ci]` commitu počas čakajúceho deploya ho tichо zruší (CI preň nevznikne, deploy gate ho označí superseded). Pred `[skip ci]` over, že predchádzajúci deploy už dobehol; inak pushni prázdny trigger commit bez skip ci

- **Globálny `min-height: 44px` touch-target rozťahuje D3 elementy** — `mobile-optimizations.css` aplikuje na ≤1024 px `min-height:44px` na `a, [role="button"], .clickable`. Akokoľvek veľké/dynamicky layoutované klikateľné elementy (treemap tiles, budúce canvas overlay handlery…) sa tak nafúknu nad svoj rect a vizuálne sa prekrývajú — vyzerá to ako bug v layout engine, nie v CSS. Fix pattern: element nesie `data-heatmap-tile` (výnimka v CSS selektore) + inline `minHeight:0/minWidth:0`. Pri pridávaní `role="button"` na layoutované elementy túto výnimku zopakovať. Diagnostika: `scripts/__probe-mobile-overlap.mjs` (Playwright DOM-overlap detektor na prode)

- **Polygon aggs = cudzí instrument pri ticker reuse (opravené 2026-09-26)** — `syncValuationHistory` ťahá históriu pod AKTUÁLNYM tickerom; pri renamoch (FB→META, FISV→FI, BK→BNY, IIVI→COHR, GOLD→B, SSUN→QXO) vracia Polygon za staré dátumy ceny iného instrumentu (META malo 2021–22 ceny ~$15 Metaverse ETF → PE~1, skok $12→$184). Oprava: `scripts/repair-renamed-ticker-history.ts --symbol=X --source=OLD_TICKER --from --to` (rewrite z reálnych closes + TTM násobky) alebo `--delete` (FIG/SAIL/SPCX nemajú starý ticker). Stray-delete ponecháva riadky na dátumoch, ktoré zdroj pokryl. Na prod aplikované: META, FI, BNY, COHR, B, FIG, SAIL, SPCX, QXO. Pri rebuild `DailyValuationHistory` od nuly sa kolízie vrátia — script treba zopakovať. Detektor: skoky >2.5× v `closePrice` medzi susednými riadkami (pozor — reálne crashe UPST −56 %, MDGL +268 % sú OK; renany spoznáš podľa dátumu zmeny tickera)

- **Redis je na porte 6380, nie 6379** — `redis-cli` bez `-p` cieli na prázdnu inštanciu a `DEL` "skončí" bez efektu. Cache flush po dátových opravách: `redis-cli -p 6380 DEL analysis:history:v2:SYM` (+ `analysis:cache:SYM`, `candles:SYM`, `prevClose:*:SYM`)
- **Polygon `weighted_shares_outstanding` ≠ aktuálny počet akcií (opravené 2026-10-17)** — je to trailing average, po splitoch/buybackoch sedí na stale ~2× úrovni (APH 2466M vs 1233M skutočné, MNST 1959M vs 980M, IESC 42M vs 20M, VMRK, CNH, MLM); `share_class_shares_outstanding` zas vie vynechať sibling triedy (DELL Class A, RKT Class D, COKE Class B → tam je weighted správne). `syncTickerDetails` arbitráž: keď sa w/s líšia >15 %, vyhráva kandidát bližší najnovšiemu `FinancialStatement.sharesOutstanding` (SEC filing). Repair existujúcich riadkov: `scripts/repair-ticker-shares.ts` (+ re-run `repair-valuation-split-artifacts.ts` pre zmenené symboly — DVH `marketCap` sa počíta z trustedShares). Pozor: ADR bundle (BP 6:1, HSBC 5:1, DEO, BHP, SHEL, PUK) a ×1000 unit glitche v statementoch (CYTK, NTNX, TEM, WAT) NIE sú bugy — nemení Ticker, read-side to rieši `rescaleShareUnitGlitches`/`bundleRatio`
- **DVH share-basis skoky uprostred série (opravené 2026-10-17)** — `DailyValuationHistory` riadky zapísané pred zmenou bázy akcií (starý sync vs `fillValuationDay`) tvoria falošný denný skok v `psRatio`/`marketCap` pri stabilnej cene → kazí `Valuation History` grafy aj `trendSignal` rev/share rast (HON falošný +92 % rev1y). Detektor: `psRatio/pPs >1.8 alebo <0.55` resp. `marketCap/pMc >1.45 alebo <0.68` pri `closePrice/pPx ∈ ⟨0.9,1.1⟩` — pôvodný threshold >4× chytal len 4:1+ splity. `repair-valuation-split-artifacts.ts` prepočíta celú sériu cez `computeDayRatios` (jednotná báza), `value→null` nerobí; po ňom flushni `trendSignal:universe:v1` + `screener:*` + `analysis:history:*`
- **Heatmap 504 stormy (opravené 2026-10-21)** — `/api/heatmap` pri cache-missi spúšťal full DB rebuild (~2–9 s) na KAŽDOM requeste → thundering herd pri premarket opene / TTL expiry → nginx 504. `getHeatmapData` má teraz single-flight `inflightRebuild` (conc. misse zdieľajú jeden rebuild) + stale-while-revalidate (stale payload sa servuje okamžite, rebuild beží na pozadí; staleness ohraničená Redis TTL 900 s). Rebuild vždy produkuje PLNÝ payload — `?limit=` sa sliceuje per-request (mobile `?limit=250` miss predtým skorcul zdieľanú cache). `mGetJsonMap` v `redis/operations.ts` je skutočné `MGET` (predtým ~1000 sekvenčných GETov na rebuild). API response nesie len `rows` (compact) — `data` field pribral `?full=1` escape hatch; nevracať ho späť defaultne (~60 % payloadu)

- **Kvartálny výkaz ≠ TTM (opravené 2026-10-22)** — flow fallbacky (`ttm.x ?? latestStmt.x`) brali najnovší statement bez ohľadu na periódu; kde TTM reťazec nemohol zbehnúť (žiaden FY + prevYearSameQ pred dátumom — typicky najstaršie okno série), osamotený kvartál s cumulative-YTD NI sa vydával za TTM → P/E ~2–4× nafúknuté (GOOG Oct'21: uložené ~107× vs reálne ~29; navyše jeho Q3'21 riadok držal single-quarter hodnoty $18.9B namiesto 9M $55.4B). Fallback je teraz len z `isAnnualPeriod` = FY + H2 (H2 = ročný report semiannual filerov BHP/DEO; ich H1 riadky nemajú flows) — čiastočná perióda → `null` → graf kreslí gap. `computeTTM`/`computeTTMAtDate` annual pool rozšírený o H2. Prod dáta: GOOG doplnených 22 výkazov z GOOGL (rovnaká konsolidovaná firma) + recompute DVH cez `repair-valuation-split-artifacts.ts --symbols=GOOG`; ~7.6k riadkov pred prvým annual výkazom (92 tickerov) vynullaných priamo (APP 9217×, BP 1437×…). Zálohy na VPS: `/root/goog_*_backup_20261022.sql`, `/root/dvh_preannual_backup_20261022.sql`. Pozor — vysoké P/E nie je automaticky bug: depresované GAAP NI dáva reálne stovky× (BE ~10k×, APP ~900×, BP ~200× FY24 s NI $390M — skutočné čísla po odpisoch); neporovnávať s forward P/E. `ADMIN_SECRET_KEY` na prode chýba → `/api/admin/cache/invalidate` vracia vždy 401 — ISR purge len cez `rm .next/server/app/{analysis,premarket,valuation,financials}/SYM.{html,rsc,meta}` + `SYM.segments/`
- **Schema/index cleanup (2026-11-27)** — dropnuté mŕtve tabuľky `ValuationHistory`/`ValuationPercentiles`/`VolumeBucket` (0 riadkov, 0 referencií v PMP/StockCV/GL) + redundantné indexy pokryté UNIQUE prefixom: DVH `symbol_idx` a covering `(symbol,date,peRatio|pbRatio)` (~130 MiB), `DailyRef_symbol_idx`, `Finnhub*_symbol_idx` (duplikát `@unique`), `DailyBlogSnapshot_date_idx` (duplikát PK). `FinancialStatement_symbol_idx` → `(symbol,endDate)`. `AnalysisCache` verdict/fund/val indexy doplnené do schémy (na prode existovali ručne). Migrácia: `prisma/migrations/20261127001500_cleanup_dead_tables_and_redundant_indexes`. Záloha pred zmenou: `/root/premarket_backup_20261127.db`. **Pravidlo: k `@unique`/`@@unique` nepridávať `@@index` na rovnaký ľavý prefix.** `FinnhubProfile`/`FinnhubPriceTarget` (0 riadkov) a `Ew*` PIT tabuľky NEMAZAŤ — číta ich StockCV (`db.ts`) a `pit-engine.ts`. `SessionPrice`/`DailyRef` história nemá retenciu zámerne — GL archive/streaks/week ju čítajú. Uvoľnené stránky (~131 MiB freelist) sa vrátia na disk až `VACUUM` (vyžaduje exkluzívny lock — robiť len v tichom okne, napr. víkend)

## Server hardening (89.185.250.213, Debian 12)

- **fail2ban aktívny** (od 2026-09-13): sshd jail, systemd backend, `banaction = ufw`, maxretry 5 / findtime 10 m / bantime 1 h. Config: `/etc/fail2ban/jail.local`. Whitelist: `95.102.193.78` (userova dynamic IP — pri zmene IP sa ban self-heals po 1 h). Status: `fail2ban-client status sshd`
- GitHub Actions runner IP sa nikdy nezabanujú — auth je cez kľúč, žiadne failed attempts
- **OTVORENÉ: sshd povolené `PasswordAuthentication yes` + `PermitRootLogin yes`** — odporúčané zmeniť na `prohibit-password` (vyžaduje potvrdenie vlastníka — riziko lockoutu)
- **`NEXT_PUBLIC_*` hodnoty sa bake-ujú do bundle pri builde** — v CI ich má smoke-test job ako env (secrets `NEXT_PUBLIC_GA_ID`/`NEXT_PUBLIC_VAPID_PUBLIC_KEY` s public-literal fallbackmi — sú to verejné hodnoty z JS bundle). Pri pridaní novej `NEXT_PUBLIC_*` env treba ju doplniť aj do `ci.yml`, inak sa na produkcii potichu rozbije príslušná feature
- **`vps-deploy.sh` nereštartuje `pmp-polygon-worker`** — po zmene `src/workers/**` treba manuálne `ssh root@89.185.250.213 'pm2 restart pmp-polygon-worker'` (worker beží cez tsx, nepotrebuje Next build)
- **Junk-filter Fáza 1 (2026-10-12)**: `conf.d/zz-junk-filter.conf` = `$junk_ua` map (whitelist `89.185.250.213` VPS cron + `95.102.` owner prefix → inak 403 pre python-requests/curl/wget/scrapy/nmap/nuclei/Go-http/okhttp/Java/axios/node-fetch/undici/got) + `snippets/junk_filter.conf` = include do 443 server blokov všetkých 4 webov (403 pre junk UA + 404 pre scanner cesty wp-*/\.env/\.git/php/exe ext; `.txt/.xml/.json/.well-known` otvorené kvôli IndexNow/ACME/manifest). **NIKDY nedeny `HeadlessChrome` — to je msnbot render crawler** (Bing renderuje stránky headless Edge, ~7k req/day; omylom zablokovaný ~10 min pri nasadení). Rollback: vymazať include riadok zo site configu
- **SEO-bot filter Fáza 2 (2026-10-12)**: `conf.d/zz-seo-bot-filter.conf` = `$seo_bot_ua` map (ShapBot/SERanking/DataForSeo/Keenable/Ahrefs/Semrush/MJ12/DotBot/Sistrix/BLEX/Timpibot/Imagesift/ScreamingFrog/Velen) — `if ($seo_bot_ua) { return 403; }` v 443 bloku každého webu hneď za junk_filter include. Zero-referral SEO-tool crawlery; verifa ~325k req/týždeň (~32 % objemu), stockcv ~11k, PMP ~12k. **Verifa navyše**: `conf.d/zz-verifa-limits.conf` = per-IP HTML rate `verifa_pages:20m 60r/m` (assety/API/ext neúčtované cez `$verifa_page` map), `limit_req ... burst=30 nodelay` server-level + v `/firma/` locations (vlastné limit_req → nededuje sa). Backupy site configov: `/etc/nginx/backup/*.bak-20261012`
- **Farm-ASN filter Fáza 3 (2026-10-18)**: `conf.d/zz-farm-asn.conf` = `geo $farm_asn` mapa (~28k v4 prefixov zo 16 čisto-cloudových ASN — Alibaba/Tencent/Huawei/AWS/GCP/Azure/M247/Hetzner/Vultr/FDC/Oculus/Datacamp; **AS13335 Cloudflare zámerne VYNECHANÝ — WARP users sú ľudia**, residential ISP NIKDY nepridávať) + `snippets/farm_asn_filter.conf` = `if ($farm_asn) { return 403; }` includnuté v 443 blokoch všetkých 5 webov za junk_filter. Zdroj prefixov: RIPEstat announced-prefixes cez `scripts/lib/farm-asn.mjs` (cache `~/.cache/pmp-farm-cidrs.json`, 7d TTL, refetch keď FARM_ASNS narastie). Generátor `scripts/gen-farm-nginx.mjs` beží na VPS, píše geo mapu + snippet + idempotentne vkladá include, `nginx -t` gate pred reloadom; PM2 `pmp-farm-asn-map` (nedeľa 05:00 UTC, `pm2 start ecosystem.config.cjs --only pmp-farm-asn-map`). Pokrytie pozorovanej farmy ~97 %. Deploy health-checks bežia na localhost:3001 → Azure block nerozbije CI. **`curl` UA = 403 od junk filtra — dostupnosť webov testovať s browser UA.** Prvých ~25 min: 217 farm IP / ~9.8k req denied (Verifa ťažko zasiahnutá). Rollback: vymazať `include ...farm_asn_filter.conf` zo site configov

## Analytika (GSC/GA4) a traffic

- **Report skripty**: `scripts/gsc-report.ts` a `scripts/ga4-report.ts` cez SA kľúč `~/.config/pmp/gcp-service-account.json` (env `GOOGLE_APPLICATION_CREDENTIALS`). GA4 `PROPERTY_ID=517675266` (measurement `G-VQ1P6MDRRW`, v `.env.local` ako `GA4_PROPERTY_ID`). GA4 Admin API je v GCP projekte `47392532694` disabled — property ID sa nedá vylistovať programovo
- **Denný digest**: `npm run traffic` (`scripts/traffic-report.ts`, `--days N`, `--skip-nginx`) — trojvrstvový model: **RAW** (všetky GA4 sessions) → **RENDERED** (session má page_view; SPA posiela `page_view` manuálne cez `send_page_view:false` + `GAListener` po hydratácii — `(not set)` landing = žiadny page_view) → **HUMAN~** (rendered minus SG/CN/`(not set)` krajina + `(not set)`/`(data not available)` zdroj). `⚠farm-leak?` keď human~ ≫ engaged — pozri poznámku nižšie. Plus nginx browser-IP count cez SSH na VPS (IP, ktorá stiahla HTML + `_next` JS = renderujúci browser, zachytí aj adblock userov)
- **Portfolio digest**: `npm run traffic:all` (`scripts/portfolio-traffic.ts`, `--days N`, default 1=včera) — PMP GA4 tiers + nginx "browser IP" (HTML stránka + `.js` asset s refererom domény, minus crawler UA a vlastné IP) pre všetky tri weby z VPS rotovaných logov (`access.log` / `earnings-table.access.log` / `verifa_perf.log`). GA4 property IDs: PMP `517675266`, Verifa `549637432`, StockCV `558473004`, ET `503907803`, GL `558867999` (env `*_GA4_PROPERTY_ID`). **Verifa GA4 NIE JE mŕtva** — je consent-gated (`Analytics.tsx` načíta gtag až po cookie accept, ~25–35 % consent rate), takže GA4 vidí len podmnožinu (~5–15 sess/deň so zdravým engagementom); plný ľudský odhad je nginx humans~. Od ~2026-10-02 farma renderuje → nginx číslo na PMP je horný odhad, trust = GA4 engaged
- **Human filter**: `npm run traffic:humans` (`scripts/human-filter.ts`, `--days N`, `--skip-enrich`) — prísnejší variant pre **všetkých 5 webov** (PMP, ET, Verifa, StockCV, GL): per-IP behaviorálna agregácia (awk cez SSH → TSV) + ip-api batch ASN/proxy/hosting enrichment (cache `~/.cache/pmp-ipinfo.json`). Lievik: rendered → behaviorálne OK (≥3 assety alebo ≥10 s dwell alebo ≥2 stránky) → nie datacenter/proxy ASN → **humans~**. Od 18.10.: reportuje aj **edge-blocked farm IPs** (403 cez geo mapu — awk emituje status403 stĺpec; 403 requesty sa NEPOČÍTAJÚ do pg/jsref/asset counterov, zamietnutý request ≠ render). Lokálna farm-ASN detekcia ide primárne cez `scripts/lib/farm-asn.mjs` CIDR ranges (buildFarmRanges + asnOf binary search, contained prefixy sa zahadzujú) — ip-api enrichment sa na farm IP vôbec nepáli (quota šetrená, 429-resistant). Stále horný odhad — residential-proxy farma prejde, CN krajina na PMP leakuje; cross-check = GA4 engaged. 8.10.2026: PMP 415→127 (Alibaba/Tencent datacenter −287), Verifa 50→29 (SK:20 jadro), ET 0
- **GA4 `human_signal` event (2026-10-18)**: `initHumanSignal()` v `src/lib/ga.ts`, volané z `GAListener` per page view — po 15 s (alebo ≥3 s pri odchode zo stránky) pošle event s parametrami `hs_webdriver` (navigator.webdriver), `hs_mouse`, `hs_scroll`, `hs_input` (mouse/touch/key/none), `hs_dwell` (s). Farma s reálnymi browsermi prejde render checkom, ale webdriver=1 alebo nulová input entropia ju prezradí. Parametre `hs_*` prefixed — NIKDY rezervované názvy (source/medium/campaign). **User TODO: registrovať `hs_*` ako event-scoped custom dimensions v GA4 Admin** (~24 h po prvom evente sa objavia v dropdowne)
  - `--chart` — HTML graf do `/tmp/portfolio-humans.html` (stacked humans~ stĺpce per web za ~8 dní + PMP GA4 engaged/human~ linky za 28 dní + panel request objemu); `--no-open` vypne auto-otvorenie; PNG screenshot cez `npx playwright screenshot file:///tmp/portfolio-humans.html out.png`
- **GA4 reserved-param pasca (fixnuté 2026-09-20)**: parametre `source`/`medium`/`campaign` v `event()` prepisujú atribúciu celej session (164 sess/28d spadlo do "Unassigned" ako `heatmap / (not set)`). V eventoch používame `click_source` — pri pridávaní nových eventov nikdy neposielať rezervované názvy. `click_source` je registrovaná ako event-scoped custom dimension (GA4 Admin, 2026-09-30) — queryable ako `customEvent:click_source`, ale GA4 ne-backfilluje staré eventy (historické kliky = `(not set)`)
- **PENDING — GA4 custom dims na chart eventy (deploy 2026-10-07, `d2bd3100`)**: nové eventy `chart_mode`/`chart_metric`/`chart_compare`/`chart_indicator`/`chart_period` + `section_view` (IntersectionObserver v `ChartSection`) — overené firing na prode. **User TODO: registrovať event-scoped custom dimensions `mode`, `metric`, `symbol`, `state`, `ind`, `period`, `section`, `ticker`** — GA4 dropdown ukáže parametre až ~24h po prvom evente (2026-10-07 ~21:00 UTC), preto registrácia čaká. Bez registrácie sú queryable len počty per event-name. Alternatíva: povoliť GA4 Admin API v GCP `47392532694` a zaregistrovať skriptom
- **Growth mapa (audit 2026-10-03)**: SEO = DONE/monitor (interné linky SSR OK, demand overený, objem malý — nerobiť ďalší SEO projekt). **Retention = najväčší strategický gap** — session≈user, žiadny return loop. Nasledujúci projekt po social/Threads experimentoch: favorite ticker → alert/notifikácia → "NVDA moved +6%" → return visit. Zatiaľ NEIMPLEMENTOVAŤ — najprv nechať bežať aktuálne experimenty a nazbierať dáta
- **~80–95 % GA4 "traffic" je scraping farma** (audity 2026-09-20 a 2026-10-03): Singapore/Čína + proxy RoW, `(direct)/(none)`, historicky sessions bez pageviews — headless browseri + priame hity na `/api/stocks`, `/api/heatmap`, `/api/indices/*` (replayujú frontend cally, vidno v nginx access logu). **Od ~2026-10-02 farma renderuje stránky** (page_view už nie je dôkaz človeka — vtedy `human~` prestreľuje a report flaguje `⚠farm-leak?`; spoľahlivý cross-check je `engaged`, reálni renderovaní ľudia majú ~90 %+ engaged). Reálny baseline ~15–30 estimated-human sessions/deň (~22 rendered/deň priemer ako širšie pozorované číslo; spike 25.9. = 55 rendered, široký multi-source organický deň, nie jeden ticker/share event); hlavný organický zdroj = **Bing ~4× Google** (GSC ~8 klikov/28d, pos ~66); AI referrers (chatgpt/copilot/perplexity) ~70 sess/28d. Čitateľ GA4 reportov má vždy kontrolovať krajinu/pageviews/engagement, nie raw sessions

## Dátové zdroje cien

- **Polygon Starter ($29/mo) = 15-min delayed** — `lastTrade`/`lastQuote` v snapshotoch sú prázdné, len `min` bary oneskorené ~15 min. Real-time vyžaduje Advanced ($199/mo)
- **TradingView scanner overlay** (`src/workers/polygon/tradingviewOverlay.ts`): počas pre/live/after session merge-uje real-time `premarket_close`/`close`/`postmarket_close` do Polygon snapshotov pred normalize→upsert. Batch ~100 tickerov/POST, bez auth. Opt-out: `TV_OVERLAY=0`. Pri 429/chybách automaticky degraduje na Polygon-only (5min cooldown)
- **Yahoo neoficiálne API NEPOUŽÍVAŤ pre polling** — v7 quote aj v8 chart 429-ujú datacenter IP po ~10 requestoch (testované 2026-09-15)

## Earnings architektúra (cleanup 2026-10-09)

- **Jediná živá cesta**: PM2 `cron-earnings-calendar` → Finnhub+Yahoo → `EarningsCalendar` DB → `getEarningsRange()`/`getEarningsWeekMap()` (batch enrichment, žiadne N+1) → SSR/ISR stránky + `/api/earnings/{day,dates,week,today}`. Všetko okolo toho (`/api/earnings-calendar`, `/api/earnings/yahoo`, `/api/earnings-finnhub`, `/api/earnings/monitor`, `services/earningsService.ts`, `earningsScheduler.ts`, `earnings-filter.ts`) bolo mŕtve — ZMAZANÉ, nevracať
- **Response envelope**: všetky `/api/earnings/*` vracajú `{ success, data, count, timestamp }`
- **Time vocab**: DB môže obsahovať `bmo|amc|dmh|dmt|tbd`; čítacia vrstva normalizuje cez `normalizeTime()` (earningsSSR) / `classifyEarningsTime()` → `dmh`/`dmt` = during-market → bucket `tbd`/`timeTbd`. Nikdy nebucketuj `dmt` do afterMarket
- **Cron write je transakcia** `deleteMany`+`createMany` per deň a beží len keď replacement data existujú — transient outage nesmie vyčistiť naplnený deň
- **`FINNHUB_TOKEN` bez fallbacku** — hardkódovaný token bol odstránený z `cron/earnings-calendar/route.ts` (žije v git history → **rotovať na Finnhub dashboardi**). Bez env premennej cron len loguje skip
- Zdieľaná tabuľka `/earnings` + `/earnings/date/[date]` = `EarningsTable` v `src/components/earnings/EarningsShared.tsx`

## Verifikácia po deplloy

```bash
curl -sI https://www.premarketprice.com/heatmap | head -1   # očakávať 301 (www → non-www)
curl -s -o /dev/null -w '%{http_code}' https://premarketprice.com/llms.txt   # 200
curl -s https://premarketprice.com/analysis/AAPL | grep -c FinancialProduct  # ≥1 (JSON-LD stock schema)
```

## Build & testy (lokálne)

- `npm run build` (Turbopack/webpack podľa next.config), `npx tsc --noEmit`, `npx jest`
- Lokálne bez Redis/DB: ticker stránky vracajú 404 (environmentálny limit, nie bug)
- **`next dev` (Turbopack) zlyháva na `globals.css`** — "Invalid empty selector" pri vnorenom `@supports` v `@media` (pre-existing, webpack build prejde). Na lokálny render smoke použi `npm run build` + `NODE_ENV=production npx tsx server.ts`

## Screener — P/E vs vlastná história (2026-10-12)

- `AnalysisCache.pePercentile` + `peVsMedian3yPct` — materializované scoreCalculatorom (`calculateScores`, pri každom recompute). Backfill: `npx tsx scripts/backfill-pillar-scores.ts` (skipVerdict+skipNotify, bez AI volaní). Nové polia na prode vyžadujú `git pull` + `npx prisma generate` na VPS pred backfillom — tsx skripty používajú generovaného klienta z node_modules, nie schema.prisma
- Screener source `'analysis'` v `RANGE_FILTERS` mapuje min/max params na `analysisCache.is` relation filter — spája sa so score filtrami do jedného `is:` (nekombinovať do dvoch relation blokov, Prisma by spojil AND pníkmi nesprávne)
- `peVsMedian3yPct` okno sa kotví na posledný DVH riadok (nie wall-clock), min. ~120 obs inak null — null riadky filter automaticky vylučuje (relation `is` semantics), čo je želané: história-chudobné tickery nesmú vyzerať lacno

## Early Winners score pipeline

- **Tok**: quant engine (separátna Postgres PIT DB, `QUANT_DB_URL`) → `npm run quant:score -- --as-of <dátum> --json-out <súbor>` → JSON sa prenesie na VPS → `scripts/import-ew-scores.ts` upsertne do `EwScoreSnapshot` (SQLite) → renderuje `/screener/early-winners` + minimalistickú `EW Score` bunku v Key Metrics na `/analysis/[ticker]`
- Engine sa **NEIMPORTUJE** do Next runtime (`src/lib/quant` je mimo app tsconfig); hranica = JSON kontrakt `ew-score-export/1` (validácia v `src/lib/earlywinners/score-import.ts`)
- PM2: `cron-ew-score-import` denne 05:30 UTC, súbor cez `EW_EXPORT_PATH` (default `/var/www/premarketprice/data/ew-scores.json`) — importér bez súboru skončí exit 2, nič nerozbije
- Importer je idempotentný na `(symbol, asOfDate)`; tickery mimo `Ticker` tabuľky (delisted z frozen universe) preskočí — produkt ukazuje len live tickery
- Skóre sú **V5-B current-data** — EARNINGS stĺpec je BLOCKED (žiadne PIT consensus dáta), nikdy nie 0. Neprezentovať ako backtest ani V5-C výsledok

## Key Metrics dátová vrstva (audit 2026-09)

**Unified-source pravidlá** (porušenie spôsobilo MU: P/E 129x Finnhub vs náš TTM 23x; FCF margin 29% TTM vs True FCF 1.9% FY):

- **P/E**: production source = vlastný TTM (`price × shares / TTM netIncome` v `computeMetrics` → `metrics.currentPe`). `finnhubMetrics.peRatio` = screener/filter báza — **od 2026-10 mapované na Finnhub `peTTM`** (excl-extraordinary = market konvencia; CMCSA incident: `peNormalizedAnnual` vracal 3.83 vs referenčných ~6.98). Pozor — own-GAAP TTM zahŕňa one-time gainy (CMCSA Q2'25 ~$9B → own P/E ~4.6 vs excl-extra ~6.8); excl-extra vlastný TTM nemáme. Rovnaký zdroj používa `scoreCalculator` (valuation score + percentile) aj `displayPeRatio` v `page.tsx` (hero, FAQ, schema)
- **Flow metriky**: Operating margin, CapEx/Rev, SBC/Rev, FCF margin, True FCF margin — všetky TTM cez `computeTTM` (polia `operatingCashFlow`, `capex`, `sbc` exportované v `ttm`). True FCF = `(TTM OCF − |TTM CapEx| − TTM SBC) / TTM Rev` = FCF margin − SBC/Rev
- **PEG**: Finnhub `pegRatio` sa zobrazuje len ak ich `peRatio` nediverguje >2× od nášho `currentPe` (iný basis → internally contradictory). Growth basis Finnhub PEG nie je zdokumentovaný — vlastný PEG neimplementovať bez vyjasnenia definície
- **Percentile text**: `formatPePercentile` v `scoreCalculator` — absolútne extrémy dostávajú explicitné wordingy, nikdy "top 0%"
- **Konzistencia chránená testom**: `src/__tests__/keyMetricsConsistency.test.ts` — reconciliácia P/E↔EPS, FCF↔True FCF, shared TTM báza, PEG suppression, percentile wording

**Dostupnosť dát** (prod DB, 2026-09):

| Položka | Stav | Zdroj |
|---|---|---|
| Denná história P/E, P/S, EV/EBIT, FCF yield | ✅ ~856K riadkov, 704 tickerov | `DailyValuationHistory` — **TTM báza** (od opravy 2026-09; predtým evEbitda/fcfYield annual) |
| Percentile vs vlastná história | ✅ `valuationHistoryStats` v `/api/analysis` response | `buildValuationHistory` + `summarizeSeries` v `services/analysis/valuationHistory.ts`; tooltipy v Key Metrics |
| Sector/industry mediány | ✅ derivable | agregácia `FinnhubMetrics` podľa `Ticker.sector` |
| EPS/FCF/EBITDA CAGR, share count, SBC história, ROIC/ROE trendy | ✅ | `FinancialStatement` (~43 periód/ticker) |
| Analyst price targets, recommendation counts | ⚠️ tabuľky existujú, **0 riadkov na prod** | `FinnhubPriceTarget`, `FinnhubRecommendation` — sync pipeline nenaplnená |
| Forward estimates | ⚠️ len ~26 riadkov s `epsEstimate` | `EarningsCalendar` |
| Precomputed percentiles | ⚠️ schéma existuje, 0 riadkov | `ValuationPercentiles` |
| Estimate revisions, one-off items, maint./growth capex split | ❌ žiadny zdroj | — |

`humanPeInfo`/`humanDebtInfo` sa renderujú z `AnalysisCache` — stale texty sa prepíšu refresh cyklom (POST `/api/analysis/[ticker]`).

**Historická valuation vrstva**:

- `computeTTMAtDate` vracia TTM pre všetky polia (NI, rev, EBIT, OCF, CapEx) — `syncValuationHistory` píše všetky 4 násobky na TTM báze
- `repair-valuation-history-ttm.ts` — lokálny recompute všetkých 4 násobkov na TTM báze. **Od 2026-09-30 aj split-normalizácia**: pre-split éra peRatio/psRatio bola ~10-20× podhodnotená (pre-split shares vs post-split ceny — AVGO medián 5.2→52, implied 31→312). Script najprv in-memory normalizuje statements cez `applySplitAdjustments` (Polygon) + consecutive-jump fallback + `applyPostSplitAdjustment`. Po repair-e treba flushnúť Redis `analysis:history:*` + `analysis:cache:*`, ináč sa servuje stale. Reziduum: riadky staršie ako coverage `FinancialStatement` (napr. GOOGL 2021 ~P/E 1.4) sú nenapraviteľné lokálne
- Percentilový kontext je v metric tooltipoch (`histTip`), nie v layoute — žiadny UI redesign
- `metrics.evEbit` = vlastné EV/TTM-EBIT (D&A nemáme → EBIT, nie EBITDA); tabuľka labeluje `EV/EBIT`, Finnhub `evEbitda` ostáva fallback pod vlastným labelom
- `metrics.fcfYield` = vlastné TTM FCF/mcap (predtým annual snapshot — LLY: 0.3% → 1.2%)

**Denný valuation fill + freshness monitoring (2026-09-29)**:

- `post-market-reset` po `saveRegularClose` volá `fillValuationDay()` (`src/services/analysis/fillValuationDay.ts`) — lokálny fill nového trading-day riadku (DailyRef.regularClose + TTM statements, žiadne API). Bez neho pokrytie nového dňa čakalo na lazy per-ticker sync — incident 28.9.: len 16/995 riadkov. Repair/historický fill: `npx tsx scripts/fill-valuation-day.ts --date=YYYY-MM-DD`. Násobky počíta `computeDayRatios` (zdieľané s `syncValuationHistory`) — per-field fallback na najnovší výkaz, ktorý dané pole reportuje (niektoré filingy nemajú `sharesOutstanding`/BS polia → predtým celý ticker null; CMCSA Q1'26)
- `/api/health/data` — data-freshness endpoint (vždy 200, status v JSON): DailyRef rows/close coverage, valuation coverage, stale ticker prices, AnalysisCache age vs `getExpectedCompletedSession` (víkendy/holidays/preco-cutoff handled). `pmp-health-monitor` ho fetchuje a alertuje na degraded/unhealthy
- `DailyValuationHistory.date` aj `DailyRef.date` = **ET-midnight instant** (04:00/05:00 UTC podľa DST), nie UTC-midnight — pri SQL repairoch brať hodnotu z DB, nie `strftime('%s', date)`
- Foreign ADR tickery (TSM/ASML/BABA/SAP/NVO/RY…) majú **0 FinancialStatement riadkov** (Finnhub nepokrýva) → `calculateScores` píše explicitný insufficient-data row (null scores + fresh updatedAt) — predtým tichý return zamrazil posledný score naveky (TSM:100 bez fundamentov); valuation riadky sa píšu price-only
- Mŕtve tickery vyčistené 2026-09-29: zmazané FI (dead dup — live je FISV), BK (rename → BNY už existoval; jeho 38 statements zmigrované SQL UPDATE na BNY), QUALCOMM/MESSO/CELLDEX (zombie bez Polygon dát). Rename: `scripts/rename-ticker.ts` (FK `on_update: CASCADE` migruje children automaticky), delete: `scripts/delete-dead-tickers.ts` (`on_delete: CASCADE`). DOMO zostáva — reálny low-volume ticker
- **BNY ticker-collision pozor**: Polygon vracia pod `BNY` za obdobie do ~2026-05 cudzí ~$10 fond — BNY valuation riadky 2021→2026-05 sú už opravené z BK histórie; pri `syncValuationHistory('BNY')` full refetche sa kolízia vráti (incremental OK — lastRecord je aktuálny)

**Statement freshness + mass repair (2026-10-06)**:

- **Prod DB nemá `_prisma_migrations`** — schéma sa historicky aplikovala cez `db push`/priame ALTER, migration súbory sú len dokumentácia. Additívne stĺpce na prode: `ALTER TABLE` priamo (better-sqlite3 `busy_timeout` zvládne WAL lock) + migration súbor do repa
- `Ticker.providerPeriodEnd` + `fundamentalsCheckedAt` píše `syncFinancials` pri každom syncu (najnovšia ponúknutá perióda providerov ∪ post-sync DB max). `daily-integrity-check` reportuje `fresh / staleProvider / staleAge / neverChecked` — staleProvider = provider ponúka novšie než máme (reálna chyba), staleAge = nikde nič novšie (fiskálne kalendáre — MSFT/ADP/INTU končia FY v júni, ich "staleness" je legit)
- **Finnhub XBRL laguje ~1 kvartál** za SEC — `syncFinancials` ma `gapfill` vetvu cez stockanalysis.com (diskrétne kvartály → YTD konverzia, `abs()` normalizácia capex/sbc vs SA negatívna konvencia) + `ebitNeedsSaVerify` (fabrikovaný EBIT nikdy neprepíše SA-overený). Masívny backfill: `scripts/backfill-statement-gaps.ts` (nastaví POST /api/analysis cez plný pipeline vrátane ISR invalidate; 2026-10-06: 856 stale → 794 improved, 62 legit no-newer-filing)
- Po hromadnej statement oprave zbehnúť `repair-valuation-history-ttm.ts --after=<dátum>` — DVH riadky zo stale okna držia zlé násobky (2026-10-06: --after=2026-06-01, 81K riadkov scan / 79K updated), potom flush `redis-cli -p 6380 --scan --pattern "analysis:*" | xargs DEL` + `rm -rf .next/server/app/{analysis,valuation}` (ISR artefakty sú per-visited-path)
- **Percentile kontrakt**: `/analysis` aj `/valuation` rankujú POSLEDNÝ DVH snapshot (close basis) — rovnaký ticker+dátum+séria = rovnaký percentile; live-price basis na analysis stránke sa používa len pre headline P/E
- `scripts/qa-ticker-sample.ts` — 24-ticker cross-section probe (latestQ age, TTM, násobky, FCF source, pillars, verdict)

## Pillar skóre (radar, 2026-09)

- **`src/services/analysis/pillars.ts` = jediná definícia** všetkých 5 osí (4 legs × 25): Valuation, Growth, Profitability, Health, Quality. Zdieľajú ju `scoreCalculator` (zapisuje stored `healthScore`/`profitabilityScore`/`valuationScore` do `AnalysisCache`) aj `computeMetrics` (read-time `pillars` v `/api/analysis` response — radar vždy na jednom as-of snapshotte)
- **Profitability NEOBSAHUJE revenue growth** — rast žije len v Growth osi (Rev/NI/EPS CAGR + fwd implied). Nové legs: ROIC, ROE, Net margin, Operating margin — vlastná TTM báza, Finnhub len fallback
- **Quality** = Piotroski + Beneish + FCF conversion + margin stability; SBC/dilution/negative-NI sú len risk flagy v Key Metrics, nie scoring legs
- Rebríkové prahy majú skutočnú nulu (žiadny `else 5` floor); chýbajúce dáta = 0 pts, výnimka: Valuation leg null → +10 a interestCoverage null → +25 (legacy konvencie, zachované zo scoreCalculatora)
- **`PillarsRadar.tsx`** = right rail top (`/analysis/[ticker]`), pure SVG, leg breakdown cez native `<title>` + `<details>`. Radar je PROFIL, nie verdict — žiadny overall score
- EW Score sa do radaru NEMIEŠA (quant timing signal, nie fundamental pillar) — ostáva bunkou v Scores riadku
- EW quant engine má vlastný feature `profitabilityScore` (SEC margin stability) — kolízia názvov, nesúvisí s `AnalysisCache.profitabilityScore`
- Stored `profitabilityScore` sa po deployi konverguje na novú definíciu cez refresh cyklus — počas prechodu screener/heatmap/leaderboards ukazujú mix starej/novej def; Scores riadok + radar používajú read-time pillars (vždy konzistentné)
- **Opravený unit bug**: `Ticker.lastMarketCap` je v MILIARDÁCH — `scoreCalculator` ho používal raw → stored `valuationScore` bol pre tickery s lastMarketCap nafúknutý (LLY 100 namiesto 40); zároveň `latestValuation` sa fetchoval len bez `lastPrice` → tickery bez lastMarketCap mali marketCap=0 (MU: 3 legs po +10). Oprava: `×1e9` + fetch podmienka `!lastPrice || !lastMarketCap`

## Feature freeze (od 2026-09-20 deploy `48637e31`)

Stav: **Ship → Measure → Learn**. Žiadny nový feature development kým neprejdú 30-dňové metriky (GSC CTR/positions, returning users, engagement per surface).

**Core funnel hypothesis (mierať, neoptimalizovať):** mover impression → mover click → Analysis visit → ďalšia akcia (ďalší ticker / favorite / return visit). Movers→Analysis CTR je metrika #0 — ak je nízky, problém nie je v features ale v tom, či ľudia chcú "prečo" za "čo sa hýbe". Ďalšie signály: Analysis→next-page rate, Mover→Favorite, alert signup (keď existuje), return rate.

**Post-freeze backlog (priorita):**
- P0/P1: identity/account layer (predpoklad alertingu) → alerting experiment; LIVE/DELAYED data transparency; EW freshness monitoring; missing-data score inflation (+10/+25 leg konvencie — correctness issue, nie feature)
- P2: sector-relative normalization; `/premarket/[symbol]` → Analysis/Movers linking; monetizácia

**Zakázané počas freeze:** nové piliere/radar vizuály, ďalšie stock page typy, AI chat, crypto/forex, mobile app, community, zložitejší portfolio tracker, SEO pages navyše.

**P0-lite: Twitter/X posting — opravené app-side, externý blocker (2026-09-21).** Dva app bugy fixnuté a deploynuté: (1) `NEXT_PUBLIC_APP_URL` chýbal v prod `.env` → OG fetch išiel na `localhost:3000` → 404 → throw pred X API — doplnené `NEXT_PUBLIC_APP_URL=http://127.0.0.1:3001` + `pm2 restart`; (2) `v1.uploadMedia` vracal 402 (media upload nie je v aktuálnom API tieri) → `socialDistributorService` uploaduje médium best-effort a pri zlyhaní postne text-only tweet (analysis link sa aj tak rozbalí do OG karty cez `/analysis/[ticker]/opengraph-image`). **Zostávajúci blocker: `POST /2/tweets` vracia 402 `credits-depleted`** — X API post kredity účtu sú za billing periódu minuté; `GET /2/users/me` funguje (`@premarketprice`), credentials sú OK. Vyžaduje akciu v X Developer Portal (usage/billing → počkať na reset alebo upgrade tieru) — app-side nie je čo fixovať. Manuálny test: `POST /api/cron/post-social` s Bearer `CRON_SECRET_KEY` (nie `CRON_SECRET` — `cronAuth` akceptuje obe, ale prod má len KEY variant). Redis `social:quota:daily:*`/`social:posted:*` sa plnia až po úspešnom tweete — failed run nič nekonzumuje. Známe chyby (nechávame): `updateCronStatus` "success" ≠ tweet publikovaný; info logy strippuje `removeConsole`; dedup lock sa setuje až po poste (race okno). Metrika: tweet→Analysis CTR, nie follower count.

**Známe akceptované riziká (monitorovať, nefixovať):**
- TV overlay = ~60–80% batch coverage, zvyšok ticho na 15-min Polygon; zdravie = `⚡ TV overlay: N/M` lines v `polygon-worker-out-*.log`, 0 cooldownov
- `ew-scores.json` = externý manuálny export; importer beží denne, ale freshness závisí od upstream mtime — kontrolovať `ls -la data/ew-scores.json`
- SQLite single-writer — prvý scaling bottleneck pri raste traffic; migrácia na Postgres až pri dôkaze loadu
- Homepage SSR self-fetchuje vlastné API (`localhost:3001`) — náchylné na cold-start timeouty

## E2E Testing Rules (Playwright)

- **Priorita lokátorov (prísne poradie)**: `getByTestId` > `getByRole` > `getByLabel` > `getByText`. **Prísny zákaz XPath** a krehkých generovaných CSS selektorov (Tailwind utility reťazce, náhodné triedy, hlboké `nth-child`). Ak chýba stabilný selektor, radšej pridaj `data-testid` do komponentu.
- **Zákaz `page.waitForTimeout()`**: žiadne pevné časové pauzy. Vždy používaj web-first assertions (`await expect(locator).toBeVisible()`) alebo explicitné čakanie na sieť (`await page.waitForResponse(...)`).
- **Povinný monitoring runtime chýb a 5xx**: každý browser E2E test musí importovať zdieľanú fixture z `e2e/fixtures/base.ts`, ktorá automaticky sleduje `pageerror`, `console.error` a 5xx API odpovede a zhodí test pri akejkoľvek neočakávanej chybe.
- **Overenie stability pred dokončením**: každý nový alebo upravený E2E test musí pred dokončením prejsť lokálne cez `npx playwright test --repeat-each=3` bez retry (0 flaky behov).
- **Spúšťanie**: `npm run test:e2e` (všetky testy), `npm run test:e2e:smoke` (`@smoke` Golden Path), `npm run test:e2e:ui` (interaktívny UI runner). Cieľovú URL možno prepísať cez `PLAYWRIGHT_BASE_URL` (default `http://localhost:3000`).

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
