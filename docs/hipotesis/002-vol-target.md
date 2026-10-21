# Hipótesis 002: exposición según la volatilidad

**Registrada:** 2026-10-21, antes de ejecutar ningún backtest de esta estrategia con datos reales.
**Estado:** ❌ RECHAZADA en la prueba principal (ningún valor reduce la caída 15 puntos)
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

### Prueba principal (2026-10-21) · BTC/USDT · 2021-02-01 → 2024-12-31 · ejecuciones #9, #10 y #11

Referencia (comprar y aguantar): peor caída −76,63 %, Sharpe 0,74, CAGR 30,30 %.
Umbrales: caída ≤ −61,63 %, Sharpe ≥ 0,74 y CAGR ≥ 18,18 %.

| target | Peor caída | Sharpe | CAGR | Exposición media | Órdenes | ¿Pasa? |
|--------|-----------|--------|------|------------------|---------|--------|
| 0.4 | −64,60 % ❌ | 0,79 ✅ | 27,19 % ✅ | 73,5 % | 72 | No |
| 0.5 | −71,82 % ❌ | 0,76 ✅ | 28,38 % ✅ | 84,0 % | 53 | No |
| 0.6 | −73,44 % ❌ | 0,75 ✅ | 28,85 % ✅ | 89,8 % | 40 | No |

**Ningún valor pasa. Hipótesis rechazada.** No se ejecutan robustez ni examen.

## Conclusiones

1. **La volatilidad no anticipó el desplome de 2022.** Fue una bajada lenta y sostenida, con volatilidad menor que la del alcista de 2021. En cripto la volatilidad sube tanto en los rallies como en las caídas, así que la estrategia recortaba exposición en las subidas y la mantenía alta en la bajada. El filtro de tendencia (001) sí recortaba las caídas porque detecta la dirección, no la agitación.
2. **Mejora marginal del Sharpe** (0,75-0,79 frente a 0,74) con pocas órdenes y costes bajos. Es real pero pequeña.
3. **Punto ciego del método (afecta también a la 001).** Una parte de cualquier reducción de la caída se debe solo a tener **menos exposición media**, no a la inteligencia de la regla. Con `target=0.4` (exposición media del 73,5 %), una asignación **fija** del 73,5 % en BTC habría reducido la caída de forma parecida, sin ninguna regla. En la 001, con N=100, la exposición media fue del 55 %.

   **Corrección para hipótesis futuras:** comparar también contra una **asignación fija con la misma exposición media** que la estrategia. Una regla solo aporta valor si supera a esa referencia, no solo al 100 % en BTC.

## Contador de pruebas múltiples

Hipótesis probadas sobre train: **3** (sma-cross 1h, trend-filter, vol-target). Presupuesto restante acordado: **1**.
