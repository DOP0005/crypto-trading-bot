# Hipótesis 002: exposición según la volatilidad

**Registrada:** 2026-10-21, antes de ejecutar ningún backtest de esta estrategia con datos reales.
**Estado:** pendiente
**Pruebas múltiples:** es la 3.ª hipótesis sobre train (2021-2024). Presupuesto acordado: como máximo 2 más después de la 001; esta consume 1.

## Motivación

La hipótesis 001 (filtro de tendencia, todo o nada) se rechazó, pero dejó una lección clara:
- **Reducir las caídas funciona:** entre 20 y 34 puntos menos que comprar y aguantar, en BTC y en ETH.
- **Salir del todo es demasiado caro:** se pierde los rebotes del mercado alcista y paga una entrada y una salida completas en cada falso arranque. En ETH, el Sharpe cayó a 0,32 frente a 0,60.

Esta hipótesis mantiene el objetivo (menos caídas sin renunciar a la mayor parte del rendimiento), pero ajusta la exposición **de forma gradual** en lugar de binaria.

**Fundamento:** en cripto la volatilidad se agrupa (a días violentos les siguen días violentos), y los grandes desplomes suelen coincidir con volatilidad muy alta. Reducir la exposición cuando la volatilidad reciente es alta es la idea de las "carteras gestionadas por volatilidad", documentada en la literatura académica para varios mercados.

## Regla

`vol-target` sobre velas diarias (agrupadas desde 1h):
- Peso invertido = volatilidad objetivo / volatilidad de los últimos 30 días (anualizada), con un máximo del 100 %. Sin apalancamiento.
- Solo reajusta si el peso deseado se aleja del actual al menos 10 puntos, para no pagar comisiones por cambios pequeños.

Parámetros fijos:
- `vol=30` (días para medir la volatilidad).
- `threshold=0.1`.
- Costes por defecto: 0,1 % de comisión y 0,05 % de deslizamiento.

## Prueba principal (train)

- **Solo tres valores** de volatilidad objetivo: `target` = 0.4, 0.5 y 0.6 (40 %, 50 % y 60 % anual). No se probará ningún otro valor de `target`, `vol` ni `threshold` dentro de esta hipótesis.
- **Ventana común:** 2021-02-01 → 2024-12-31. Es el primer día en que la estrategia puede operar con 30 días de calentamiento.
- **Par:** BTC/USDT.

Un valor de `target` **pasa** si cumple las tres condiciones frente a comprar y aguantar en la misma ventana:
1. Peor caída al menos **15 puntos menor** (por ejemplo, −60 % o mejor si la de comprar y aguantar es −75 %).
2. Sharpe ≥ el de comprar y aguantar.
3. CAGR ≥ el **60 %** del de comprar y aguantar.

Cambios respecto a la 001, justificados por lo aprendido y fijados antes de ver datos:
- El criterio de caída es **relativo** (−15 puntos) en lugar de absoluto (≤ 50 %). Así no depende de lo extremo que fuera el periodo.
- El umbral de CAGR sube del 50 % al 60 %. Una estrategia gradual nunca sale del todo, así que debería ceder menos rendimiento.

**Si pasan varios,** se elige el de mayor Sharpe; en caso de empate (diferencia < 0,02), el que haga menos órdenes.
**Si no pasa ninguno,** la hipótesis se descarta. No se prueban otros valores.

## Robustez (sin cambiar nada del valor elegido)

| Prueba | Par | Ventana |
|--------|-----|---------|
| R1 | ETH/USDT | 2021-02-01 → 2024-12-31 |
| R2 | BTC/USDT | 2021-02-01 → 2022-12-31 (incluye el desplome de 2022) |
| R3 | BTC/USDT | 2023-01-01 → 2024-12-31 (mercado alcista) |

Cada prueba cumple si: peor caída **menor** que la de comprar y aguantar **y** Sharpe ≥ **Sharpe de comprar y aguantar − 0,2**.

Se supera la robustez si cumplen **al menos 2 de las 3**.

Cambio respecto a la 001: la tolerancia de Sharpe es una **resta** (−0,2) en lugar de un factor (× 0,8). En la 001, con Sharpe negativo, el factor relajaba el criterio en lugar de endurecerlo.

## Examen (una sola vez)

Solo si se supera la robustez: el valor elegido sobre `--period test` (2025 → hoy) en BTC/USDT.
Se aprueba si la peor caída es menor que la de comprar y aguantar **y** el Sharpe ≥ el de comprar y aguantar − 0,2.

## Limitaciones conocidas

- La volatilidad pasada no garantiza la futura. Un desplome repentino con la volatilidad baja (un "cisne negro") pillaría a la estrategia con todo dentro.
- La peor caída se mide sobre cierres diarios (igual que para la referencia).
- En modo gradual no hay operaciones de ida y vuelta: no se calculan % de aciertos ni profit factor. Se informa del número de órdenes.

## Comandos

```bash
# Prueba principal
npm run backtest -- -s vol-target -p vol=30,target=0.4,threshold=0.1 --resample 1d --from 2021-02-01 --to 2025-01-01
npm run backtest -- -s vol-target -p vol=30,target=0.5,threshold=0.1 --resample 1d --from 2021-02-01 --to 2025-01-01
npm run backtest -- -s vol-target -p vol=30,target=0.6,threshold=0.1 --resample 1d --from 2021-02-01 --to 2025-01-01

# Robustez (sustituye T por el valor elegido)
npm run backtest -- -s vol-target -p vol=30,target=T,threshold=0.1 --resample 1d --from 2021-02-01 --to 2025-01-01 --symbol ETH/USDT
npm run backtest -- -s vol-target -p vol=30,target=T,threshold=0.1 --resample 1d --from 2021-02-01 --to 2023-01-01
npm run backtest -- -s vol-target -p vol=30,target=T,threshold=0.1 --resample 1d --from 2023-01-01 --to 2025-01-01

# Examen: una sola vez y solo si se supera la robustez
npm run backtest -- -s vol-target -p vol=30,target=T,threshold=0.1 --resample 1d --period test --confirm-test
```

## Resultados

_(pendiente)_
