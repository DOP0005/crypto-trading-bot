# crypto-trading-bot

Bot de trading de criptomonedas para uso propio, construido por fases. Cada fase tiene que demostrar resultados antes de pasar a la siguiente.

**Estado actual: fase 1, recolección de datos.** El bot descarga velas históricas y nuevas de BTC/USDT y ETH/USDT desde la API pública de un exchange y las guarda en PostgreSQL.

En esta fase el bot **no opera**:
- No usa API keys.
- No necesita cuenta en ningún exchange.
- No tiene código capaz de enviar órdenes.

## Hoja de ruta

| Fase | Qué hace | Criterio para avanzar |
|------|----------|----------------------|
| 1. Datos ✅ | Histórico de velas en PostgreSQL | Series completas, sin huecos sin explicar |
| 2. Backtesting | Simula estrategias sobre datos pasados con comisiones y deslizamiento | Ventaja después de costes, validada en datos no usados para diseñarla |
| 3. Paper trading | Opera en tiempo real con saldo simulado (4–8 semanas) | Resultados consistentes con el backtest |
| 4. Real mínimo | Dinero real con límites duros de riesgo | Solo si pasa la fase 3 y hay un exchange accesible |
| 5. Despliegue | VPS con Docker y alertas por Telegram | — |

## Requisitos

- Node.js 20 o superior
- Docker (para el PostgreSQL local), o una base de datos en Neon

## Puesta en marcha

```bash
npm install
cp .env.example .env        # ajusta los valores si hace falta
npm run probe               # qué exchanges responden desde tu conexión → pon uno en EXCHANGE
docker compose up -d        # PostgreSQL local en el puerto 55432 (POSTGRES_PORT)
npm run migrate             # crea la tabla candles
npm run sync                # descarga el histórico (la primera vez tarda unos minutos)
npm run status              # cuántas velas hay por par
```

## Comandos

| Comando | Qué hace |
|---------|----------|
| `npm run probe` | Prueba varios exchanges con BTC/USDT y muestra cuáles responden, cuáles bloquean tu ubicación y desde qué fecha tienen histórico. No usa la base de datos. Acepta ids concretos: `npm run probe -- okx gate`. |
| `npm run migrate` | Crea o actualiza las tablas |
| `npm run sync` | La primera vez descarga desde `BACKFILL_FROM`; las siguientes solo lo nuevo. Se puede repetir sin duplicar datos. |
| `npm run watch` | Sincroniza en bucle cada `SYNC_INTERVAL_MINUTES` minutos. Se detiene limpio con Ctrl+C. |
| `npm run status` | Resumen de velas guardadas por par |
| `npm run gaps` | Busca velas que faltan en cada serie |
| `npm test` | Pruebas unitarias |

Para ejecutar también las pruebas de integración contra PostgreSQL, usa una base de datos de pruebas **dedicada**, porque la prueba borra la tabla:

```bash
TEST_DATABASE_URL=postgres://bot:bot@localhost:55432/trading_bot_test npm test
```

## Configuración (`.env`)

| Variable | Por defecto | Descripción |
|----------|-------------|-------------|
| `POSTGRES_PORT` | `55432` | Puerto local del PostgreSQL de docker compose |
| `DATABASE_URL` | — | Cadena de conexión a PostgreSQL |
| `DATABASE_SSL` | `false` | Ponlo en `true` para Neon |
| `EXCHANGE` | `binance` | Exchange de ccxt del que se leen datos públicos |
| `SYMBOLS` | `BTC/USDT,ETH/USDT` | Pares separados por comas |
| `TIMEFRAME` | `1h` | Temporalidad de las velas (`15m`, `1h`, `4h`, `1d`...) |
| `BACKFILL_FROM` | `2021-01-01` | Desde cuándo descargar el histórico |
| `SYNC_INTERVAL_MINUTES` | `15` | Intervalo del modo `watch` |

## Notas importantes

**Acceso a la API del exchange.** Leer datos públicos no requiere cuenta, pero muchos exchanges bloquean peticiones según el país de la IP de origen (Binance, por ejemplo, responde HTTP 451 desde Cuba). Cuando eso pasa, `sync` se detiene enseguida con un mensaje claro en lugar de reintentar. Ejecuta `npm run probe` y elige un exchange que responda. Para backtesting, cualquier exchange líquido sirve: los precios de BTC/USDT apenas difieren entre ellos.

No conviene esquivar un bloqueo geográfico con VPN o servidores en otro país. Viola los términos del exchange, y si en una fase posterior el bot opera con dinero, ese mismo exchange puede congelar la cuenta.

**Los huecos no siempre son errores.** Los exchanges tienen caídas y mantenimientos, y en esos periodos no existen velas. `npm run gaps` los muestra para que puedas decidir. El backtester de la fase 2 deberá tenerlos en cuenta en lugar de inventar datos.

**Solo se guardan velas cerradas.** La vela en curso cambia de precio hasta que termina su periodo; guardarla contaminaría el histórico.

**Validación en dos capas.** El recolector descarta velas incoherentes (máximo menor que mínimo, precios fuera de rango, volumen negativo, horas desalineadas). Además, la base de datos tiene una restricción `CHECK` que las rechaza aunque algún día otro código intente escribirlas.

## Estructura

```
src/
  cli.ts                     comandos (probe, migrate, sync, watch, status, gaps)
  config.ts                  lectura y validación del .env
  market/
    types.ts                 Candle y la interfaz MarketDataSource
    timeframe.ts             conversión de temporalidades
    ccxt-source.ts           datos públicos vía ccxt, con reintentos
    errors.ts                distingue bloqueo geográfico, fallo pasajero y error definitivo
    probe.ts                 diagnóstico de acceso e histórico por exchange
  collector/
    collector.ts             sincronización incremental e idempotente
    validation.ts            validación de velas y detección de huecos
  storage/
    candle.entity.ts         entidad TypeORM
    candle-store.ts          persistencia (interfaz + implementación TypeORM)
    data-source.ts           conexión a PostgreSQL
    migrations/              esquema versionado
test/                        Jest: unitarias + integración opcional
```

El recolector depende de interfaces (`MarketDataSource`, `CandleStore`), no de ccxt ni de TypeORM directamente. Así se prueba sin red ni base de datos, y en las fases 2 y 3 el backtester y el paper trader podrán reutilizar las mismas piezas.
