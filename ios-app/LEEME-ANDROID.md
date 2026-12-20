# App de Android de World Mog Battle

Es la misma app que la de iPhone (carpeta `ios-app`): abre la web real, así que comparte jugadores,
mapa y caídas con https://worldmogbattle.pages.dev. Los cambios del juego llegan solos, sin publicar otra versión.

Extras de la app: aviso 1 hora antes de cada caída, vibración, icono propio y pantalla de «sin conexión»
que reintenta sola.

## Archivos

- `app-release.aab`: el que se sube a Google Play.
- `app-release.apk`: para instalarla directamente en un móvil Android y probarla.
- `worldmogbattle-upload.jks` + `clave-subida.txt`: la **clave de subida** de Google Play. Guárdalas en un sitio
  seguro (por ejemplo, tu Google Drive) y no las compartas. Hacen falta para publicar actualizaciones de la app.
  Si se pierden, Google permite cambiarla desde Play Console (Configuración → Integridad de la app).

## Publicar en Google Play

1. Crea la cuenta de desarrollador (25 $, un solo pago): https://play.google.com/console/signup
2. Play Console → **Crear app**: nombre «World Mog Battle», juego, gratis.
3. **Panel → Configurar la app**: rellena política de privacidad
   (https://worldmogbattle.pages.dev/mogwars/privacy.html), anuncios = **sí**, clasificación de contenido,
   público objetivo (**16 años o más**), seguridad de los datos (cámara: la foto no se recoge ni se comparte;
   identificadores de publicidad: los usa el proveedor de anuncios).
4. **Ficha de Play Store**: descripción corta y larga, icono 512×512, gráfico de funciones 1024×500 y
   capturas de móvil (sirven las de `ios-app/store-screenshots`).
5. **Pruebas → Prueba cerrada**: crea una versión y sube `app-release.aab`. Acepta que Google gestione la
   clave de firma (Play App Signing).

**Importante**: las cuentas personales nuevas tienen que tener la app en **prueba cerrada con al menos
12 personas durante 14 días seguidos** antes de poder publicarla para todo el mundo. Apunta a 12 amigos
(con su correo de Google) como probadores al principio, y que la abran de vez en cuando.

6. Pasados los 14 días: **Producción → Crear versión** con el mismo `.aab` y envíala a revisión.
