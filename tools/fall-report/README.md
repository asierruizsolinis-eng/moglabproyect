# Parte de caída

Genera la imagen (en inglés) y el texto para X de la última caída de World Mog Battle, con los datos reales de la partida.

```bash
npm i --no-save playwright   # si no está
node tools/fall-report/fall-report.mjs --out salida
```

`--all-recent` genera las caídas de las últimas 3 h (la que acaba de pasar). Banderas: flag-icons (MIT, ver LICENSE-flag-icons).
