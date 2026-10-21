# Hipótesis 001: filtro de tendencia diario

**Registrada:** 2026-10-21, antes de ejecutar ningún backtest con datos reales.
**Estado:** ❌ RECHAZADA en la robustez (1 de 3). El examen no se usó.

## Motivación

El cruce de medias 20/50 en velas de 1 hora (ejecuciones #1 y #2) perdió contra comprar y aguantar en BTC y ETH:
- Unas 100 operaciones al año, con comisiones mayores que la mitad del capital.
- Profit factor de 0,93 y 0,98.
- Una peor caída (−72 % y −78 %) casi igual a la de comprar y aguantar (−77 % y −81 %).

Comprar y aguantar rindió un 34 % anual (BTC) y un 46 % anual (ETH) en 2021-2024, pero con caídas del 77-81 %. El objetivo realista no es superar ese rendimiento, sino **reducir mucho las caídas sin renunciar a la mayor parte del rendimiento.**

## Regla

`trend-filter` sobre velas diarias (agrupadas desde 1h):
- Compra cuando el cierre supera la media de N días en más de un 1 %.
- Vende cuando el cierre cae por debajo de la media en más de un 1 %.

Parámetros fijos:
- `band=0.01`
- Costes por defecto: 0,1 % de comisión y 0,05 % de deslizamiento.

## Prueba principal (train)

- **Solo tres valores:** N = 50, 100, 200. No se probará ningún otro valor de N ni de banda dentro de esta hipótesis.
- **Ventana común:** 2021-07-20 → 2024-12-31. Es el primer día en que N=200 puede operar; los tres valores se comparan sobre la misma ventana.
- **Par:** BTC/USDT.

Un valor de N **pasa** si cumple las tres condiciones frente a comprar y aguantar en la misma ventana:
1. Peor caída ≤ 50 %.
2. Sharpe ≥ el de comprar y aguantar.
3. CAGR ≥ la mitad del de comprar y aguantar.

**Si pasan varios,** se elige el de mayor Sharpe; en caso de empate, el N mayor (menos operaciones).
**Si no pasa ninguno,** la hipótesis se descarta y se registra aquí. No se busca un cuarto valor.

## Robustez (sin cambiar nada del N elegido)

| Prueba | Par | Ventana |
|--------|-----|---------|
| R1 | ETH/USDT | 2021-07-20 → 2024-12-31 |
| R2 | BTC/USDT | 2021-07-20 → 2022-12-31 (incluye el desplome de 2022) |
| R3 | BTC/USDT | 2023-01-01 → 2024-12-31 (mercado alcista) |

Se supera la robustez si **al menos 2 de las 3** pruebas cumplen: peor caída menor que la de comprar y aguantar **y** Sharpe ≥ 0,8 × el de comprar y aguantar.

Se espera que R3 (mercado alcista) sea la más difícil: un filtro de tendencia siempre pierde algo de rendimiento cuando todo sube.

## Examen (una sola vez)

Solo si se supera la robustez: el N elegido sobre `--period test` (2025 → hoy) en BTC/USDT.
Se aprueba si la peor caída es menor que la de comprar y aguantar **y** el Sharpe ≥ 0,8 × el de comprar y aguantar.

## Limitaciones conocidas

- Con velas diarias, la estrategia hace pocas operaciones (~10 en 3,5 años). Cualquier resultado individual puede ser suerte. Por eso la robustez exige varios activos y subperiodos en lugar de fiarse de una sola ventana.
- La peor caída se mide sobre cierres diarios: dentro del día pudo ser algo mayor. Afecta por igual a la estrategia y a la referencia.

## Comandos

```bash
# Prueba principal
npm run backtest -- -s trend-filter -p period=50,band=0.01  --resample 1d --from 2021-07-20 --to 2025-01-01
npm run backtest -- -s trend-filter -p period=100,band=0.01 --resample 1d --from 2021-07-20 --to 2025-01-01
npm run backtest -- -s trend-filter -p period=200,band=0.01 --resample 1d --from 2021-07-20 --to 2025-01-01

# Robustez (sustituye N por el valor elegido)
npm run backtest -- -s trend-filter -p period=N,band=0.01 --resample 1d --from 2021-07-20 --to 2025-01-01 --symbol ETH/USDT
npm run backtest -- -s trend-filter -p period=N,band=0.01 --resample 1d --from 2021-07-20 --to 2023-01-01
npm run backtest -- -s trend-filter -p period=N,band=0.01 --resample 1d --from 2023-01-01 --to 2025-01-01

# Examen: una sola vez y solo si se supera la robustez
npm run backtest -- -s trend-filter -p period=N,band=0.01 --resample 1d --period test --confirm-test
```

## Resultados

### Prueba principal (2026-10-21) · BTC/USDT · 2021-07-20 → 2024-12-31 · ejecuciones #3, #4 y #5

Referencia (comprar y aguantar): peor caída −76,63 %, Sharpe 0,85, CAGR 37,81 %. Umbral de CAGR: 18,91 %.

| N | Peor caída | Sharpe | CAGR | Operaciones | Profit factor | ¿Pasa? |
|---|-----------|--------|------|-------------|---------------|--------|
| 50 | −57,28 % ❌ | 1,05 ✅ | 39,93 % ✅ | 20 | 2,94 | No: caída > 50 % |
| **100** | **−42,82 % ✅** | **0,94 ✅** | **34,89 % ✅** | **14** | **2,96** | **Sí** |
| 200 | −35,35 % ✅ | 0,80 ❌ | 26,64 % ✅ | 12 | 3,23 | No: Sharpe < referencia |

**Elegido: N = 100**, el único que cumple las tres condiciones.

Notas:
- N=50 supera a comprar y aguantar incluso en rendimiento, pero incumple el criterio de caída fijado antes de ver los datos. Se descarta según la regla escrita.
- Al aumentar N, la peor caída y el rendimiento bajan de forma monótona (57 → 43 → 35 % y 40 → 35 → 27 %). Es un intercambio suave entre riesgo y rendimiento, no un pico aislado en un valor: indicio a favor de que la regla captura algo real.
- Muestra pequeña (14 operaciones). La robustez debe confirmarlo.

### Robustez (2026-10-21) · N=100 · ejecuciones #6, #7 y #8

Criterio: peor caída menor que la de comprar y aguantar **y** Sharpe ≥ 0,8 × el de comprar y aguantar. Se necesitan 2 de 3.

| Prueba | Estrategia: caída / Sharpe / CAGR | Comprar y aguantar: caída / Sharpe / CAGR | Ops | Caída menor | Sharpe ≥ 0,8× | ¿Pasa? |
|--------|-------------------------|----------------------------|-----|-------------|---------------|--------|
| R1 · ETH 2021-07-20 → 2024-12-31 | −58,55 % / 0,32 / 3,77 % | −79,31 % / 0,60 / 19,12 % | 21 | ✅ | ❌ (0,32 < 0,48) | No |
| R2 · BTC 2021-07-20 → 2022-12-31 | −42,82 % / −0,08 / −8,98 % | −76,63 % / −0,34 / −35,03 % | 5 | ✅ | ✅ | Sí |
| R3 · BTC 2023-01-01 → 2024-12-31 | −29,33 % / 1,57 / 79,42 % | −26,17 % / 2,01 / 137,33 % | 9 | ❌ | ❌ (1,57 < 1,61) | No |

**Resultado: 1 de 3. Hipótesis rechazada.** El examen (2025+) no se ejecuta y sigue disponible para otras hipótesis.

Nota sobre R2: con Sharpe negativo, el umbral "0,8 × referencia" es más laxo que la propia referencia (−0,27 frente a −0,34). No cambia el resultado, porque la estrategia supera a la referencia incluso sin ese margen. Las próximas hipótesis deberían definir el criterio de Sharpe de forma que no dependa del signo.

## Conclusiones

1. **El filtro reduce las caídas de forma consistente:** entre 20 y 34 puntos en BTC y en ETH. En el desplome de 2021-2022 perdió un 13 % frente al 47 % de comprar y aguantar. Como protección, funciona.
2. **Pero el coste de esa protección es demasiado alto:**
   - En ETH acierta solo el 24 %: muchos falsos arranques, y cada uno cuesta entrar y salir.
   - En el mercado alcista de 2023-2024 se queda fuera en cada corrección y renuncia a casi la mitad del rendimiento (79 % frente a 137 % anual), e incluso con una caída algo mayor.
3. **Lección de diseño:** "todo dentro o todo fuera" es demasiado brusco. La idea de reducir el riesgo sigue siendo válida; lo que falla es la forma de aplicarla. Las próximas hipótesis deberían ajustar la exposición de forma gradual en lugar de binaria.
4. **Lección de proceso:** la prueba principal parecía un éxito claro (N=100 cumplía las tres condiciones). Solo la robustez mostró que no generaliza. Sin ella, se habría operado con una regla que en ETH rinde un 3,8 % anual frente al 19 % de no hacer nada.

## Contador de pruebas múltiples

Hipótesis probadas sobre train (2021-2024) hasta ahora: **2** (sma-cross 20/50 en 1h; trend-filter diario). Cada hipótesis nueva sobre los mismos datos aumenta la probabilidad de encontrar un falso positivo por azar. Por eso el examen es imprescindible antes de operar con cualquier hipótesis que supere train y robustez.
