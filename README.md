# crypto-trading-bot

Bot de trading de criptomonedas para uso propio, construido por fases. Cada fase tiene que demostrar resultados antes de pasar a la siguiente.

**Estado actual: fase 2, backtesting.**
- Fase 1: el bot descarga velas de BTC/USDT y ETH/USDT desde la API pública de un exchange y las guarda en PostgreSQL.
- Fase 2: simula estrategias sobre ese histórico y las compara con comprar y aguantar.

Hasta ahora el bot **no opera**:
- No usa API keys.
- No necesita cuenta en ningún exchange.
- No tiene código capaz de enviar órdenes.

## Hoja de ruta

| Fase | Qué hace | Criterio para avanzar |
|------|----------|----------------------|
| 1. Datos ✅ | Histórico de velas en PostgreSQL | Series completas, sin huecos sin explicar |
| 2. Backtesting 🔧 | Simula estrategias sobre datos pasados con comisiones y deslizamiento | Ventaja después de costes, validada en datos no usados para diseñarla |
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
npm run migrate             # crea las tablas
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
| `npm run backtest` | Simula una estrategia y la compara con comprar y aguantar (ver abajo) |
| `npm run runs` | Historial de todos los backtests ejecutados |
| `npm test` | Pruebas unitarias |

Para ejecutar también las pruebas de integración contra PostgreSQL, usa una base de datos de pruebas **dedicada**, porque la prueba borra las tablas:

```bash
TEST_DATABASE_URL=postgres://bot:bot@localhost:55432/trading_bot_test npm test
```

## Configuración (`.env`)

| Variable | Por defecto | Descripción |
|----------|-------------|-------------|
| `POSTGRES_PORT` | `55432` | Puerto local del PostgreSQL de docker compose |
| `DATABASE_URL` | — | Cadena de conexión a PostgreSQL |
| `DATABASE_SSL` | `false` | Ponlo en `true` para Neon |
| `EXCHANGE` | `okx` | Exchange de ccxt del que se leen datos públicos |
| `SYMBOLS` | `BTC/USDT,ETH/USDT` | Pares separados por comas |
| `TIMEFRAME` | `1h` | Temporalidad de las velas (`15m`, `1h`, `4h`, `1d`...) |
| `BACKFILL_FROM` | `2021-01-01` | Desde cuándo descargar el histórico |
| `SYNC_INTERVAL_MINUTES` | `15` | Intervalo del modo `watch` |

## Backtesting

```bash
npm run backtest                                         # sma-cross 20/50 en BTC/USDT, periodo train
npm run backtest -- -s sma-cross -p fast=10,slow=100     # otros parámetros
npm run backtest -- --symbol ETH/USDT --fee 0.0008       # otro par, otra comisión
npm run backtest -- --from 2022-01-01 --to 2023-01-01    # rango personalizado
npm run backtest -- -s trend-filter -p period=200 --resample 1d   # velas diarias agrupadas desde 1h
npm run runs                                             # historial
```

Opciones: `--resample` (agrupa en 2h, 4h, 6h, 8h, 12h o 1d; solo usa días o grupos completos), `--capital` (1000), `--fee` (0.001 = 0,1 %), `--slippage` (0.0005), `--fraction` (1 = todo el capital por compra), `--no-save`.

### Reglas del motor

1. **Sin mirar al futuro.** La estrategia decide al cierre de una vela y la orden se ejecuta en la apertura de la siguiente. Además, la estrategia solo recibe las últimas `lookback` velas, así que es imposible que vea datos futuros aunque el código tenga un error.
2. **Costes reales.** Cada compra y cada venta pagan comisión y deslizamiento. Una posición abierta al final del periodo se cierra con costes; no se regala la salida.
3. **Siempre contra comprar y aguantar.** El benchmark corre sobre exactamente el mismo periodo y con los mismos costes.
4. **Calentamiento.** Las velas anteriores al periodo solo alimentan los indicadores. No se opera ni se mide antes de la fecha de inicio. Si no hay historia suficiente (por ejemplo, una media de 200 días con datos desde enero de 2021), la comparación entera, también la de comprar y aguantar, empieza el primer día en que la estrategia puede operar, y el comando lo avisa.

### Periodos: diseño frente a examen

| Periodo | Fechas | Uso |
|---------|--------|-----|
| `train` | 2021-01-01 → 2024-12-31 | Diseñar y ajustar. Todas las veces que haga falta. |
| `test` | 2025-01-01 → hoy | Examen final. **Una vez**, con la estrategia y los parámetros ya decididos. |

Cualquier periodo que toque 2025 o después exige `--confirm-test`, se registra siempre (aunque se pase `--no-save`) y avisa si esa misma configuración ya se había examinado. La razón: si miras el examen, ajustas y vuelves a mirar, estás diseñando con los datos de examen, y el resultado deja de predecir nada.

### Registro

Cada ejecución se guarda en la tabla `backtest_runs`: estrategia, parámetros, periodo, costes, métricas de la estrategia y del benchmark. Es el diario de decisiones del proyecto: qué se probó, cuándo y con qué resultado.

### Métricas

- **Rendimiento total y anual (CAGR).**
- **Peor caída (drawdown):** la mayor pérdida desde un máximo previo. Es lo que se siente en el estómago.
- **Sharpe:** rendimiento por unidad de volatilidad, anualizado. Por encima de 1 es bueno; comprar y aguantar BTC suele rondar 1.
- **% de operaciones ganadoras, ganancia media y pérdida media:** una estrategia puede acertar solo el 35 % y aun así ganar, si sus ganancias son mucho mayores que sus pérdidas.
- **Profit factor:** ganancias brutas entre pérdidas brutas. Por debajo de 1, pierde dinero.
- **Exposición media y comisiones pagadas:** la exposición es la fracción media del patrimonio invertida. Muchas operaciones significan muchos costes.
- En modo gradual no hay operaciones de ida y vuelta: % de aciertos y profit factor aparecen como "—", y se informa del número de órdenes.

### Estrategias disponibles

| Nombre | Parámetros | Idea |
|--------|-----------|------|
| `buy-and-hold` | — | La referencia. |
| `sma-cross` | `fast`, `slow` | Compra cuando la media rápida cruza al alza la lenta; vende al cruzar a la baja. |
| `trend-filter` | `period`, `band` | Mantiene el activo mientras el cierre esté por encima de su media (con una banda de tolerancia); pasa a liquidez si cae por debajo. Busca esquivar los grandes desplomes. ❌ Hipótesis 001 rechazada. |
| `vol-target` | `vol`, `target`, `threshold` | Exposición gradual: invierte `target` / volatilidad reciente (máximo 100 %). Reduce la posición cuando el mercado se agita. Solo reajusta si el cambio supera `threshold`. |

Hay dos estilos de estrategia:
- **Todo o nada** (`decide`): comprar o vender todo.
- **Exposición gradual** (`targetWeight`): devuelve qué fracción del patrimonio debe estar invertida, y el motor compra o vende la diferencia en la apertura siguiente, pagando costes en cada reajuste.

### Hipótesis

Cada idea se registra en `docs/hipotesis/` **antes** de ver los resultados: qué se prueba, con qué valores exactos y qué cuenta como éxito. Después se anotan los resultados en el mismo archivo, salgan bien o mal. Es la defensa principal contra el sobreajuste.

### Añadir una estrategia

Implementa la interfaz `Strategy` en `src/backtest/strategies/` (nombre, parámetros, `lookback` y `decide()` o `targetWeight()`) y regístrala en `src/backtest/strategies/index.ts`. Ver `sma-cross.ts` como ejemplo.

## Notas importantes

**Acceso a la API del exchange.** Leer datos públicos no requiere cuenta, pero muchos exchanges bloquean peticiones según el país de la IP de origen (Binance, por ejemplo, responde HTTP 451 desde Cuba). Cuando eso pasa, `sync` se detiene enseguida con un mensaje claro en lugar de reintentar. Ejecuta `npm run probe` y elige un exchange que responda. Para backtesting, cualquier exchange líquido sirve: los precios de BTC/USDT apenas difieren entre ellos.

No conviene esquivar un bloqueo geográfico con VPN o servidores en otro país. Viola los términos del exchange, y si en una fase posterior el bot opera con dinero, ese mismo exchange puede congelar la cuenta.

**Los huecos no siempre son errores.** Los exchanges tienen caídas y mantenimientos, y en esos periodos no existen velas. `npm run gaps` los muestra para que puedas decidir. El backtester no inventa velas en los huecos: simplemente pasa a la siguiente vela que existe.

**Solo se guardan velas cerradas.** La vela en curso cambia de precio hasta que termina su periodo; guardarla contaminaría el histórico.

**Validación en dos capas.** El recolector descarta velas incoherentes (máximo menor que mínimo, precios fuera de rango, volumen negativo, horas desalineadas). Además, la base de datos tiene una restricción `CHECK` que las rechaza aunque algún día otro código intente escribirlas.

## Estructura

```
src/
  cli.ts                     comandos de datos (probe, migrate, sync, watch, status, gaps)
  commands/backtest.ts       comandos backtest y runs
  config.ts                  lectura y validación del .env
  market/
    types.ts                 Candle y la interfaz MarketDataSource
    timeframe.ts             conversión de temporalidades
    ccxt-source.ts           datos públicos vía ccxt, con reintentos
    errors.ts                distingue bloqueo geográfico, fallo pasajero y error definitivo
    probe.ts                 diagnóstico de acceso e histórico por exchange
    resample.ts              agrupación de velas (1h → 4h, 1d...)
  backtest/
    engine.ts                simulación: ejecución en la apertura siguiente, costes, cierre final
    metrics.ts               rendimiento, CAGR, drawdown, Sharpe, profit factor...
    periods.ts               separación train/test
    runner.ts                estrategia contra benchmark y conclusiones
    strategies/              buy-and-hold, sma-cross, trend-filter, vol-target y el registro
  collector/
    collector.ts             sincronización incremental e idempotente
    validation.ts            validación de velas y detección de huecos
  storage/
    candle.entity.ts         entidad TypeORM
    candle-store.ts          persistencia de velas (interfaz + implementación TypeORM)
    backtest-run-store.ts    registro de backtests
    data-source.ts           conexión a PostgreSQL
    migrations/              esquema versionado
test/                        Jest: unitarias + integración opcional
docs/hipotesis/              hipótesis registradas antes de probarlas, con sus resultados
```

El recolector depende de interfaces (`MarketDataSource`, `CandleStore`), no de ccxt ni de TypeORM directamente. Así se prueba sin red ni base de datos. El motor de backtesting es una función pura sobre un array de velas: el paper trader de la fase 3 reutilizará las mismas estrategias.
