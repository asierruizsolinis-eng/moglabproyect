# App de iPhone de World Mog Battle

La app abre la web real (https://worldmogbattle.pages.dev/mogwars/): mismos jugadores, mismo mapa, mismas caídas.
Cada cambio en la web aparece en la app al momento, sin publicar otra versión.

Extras que solo tiene la app:
- Aviso en el móvil 1 hora antes de cada caída (se pide permiso después del primer ataque).
- Vibración al atacar y cuando cae un país.
- Pantalla propia si no hay conexión, icono y pantalla de inicio.

## Lo que necesitas (una sola vez)

1. **Cuenta de Apple Developer** (99 $ al año, obligatorio para la App Store):
   https://developer.apple.com/programs/enroll/
2. **Registrar el identificador de la app**: developer.apple.com → Certificates, Identifiers & Profiles →
   Identifiers → «+» → App IDs → App → Bundle ID explícito: `com.neomatax.worldmogbattle`.
   No hace falta marcar ninguna capacidad extra.
3. **Crear la app en App Store Connect**: https://appstoreconnect.apple.com → Apps → «+» → Nueva app →
   plataforma iOS, nombre «World Mog Battle», idioma principal, el Bundle ID anterior, SKU `worldmogbattle`.
4. **Crear la clave de la API**: App Store Connect → Usuarios y acceso → Integraciones →
   App Store Connect API → «+» → nombre «GitHub», acceso **Admin**. Descarga el archivo `AuthKey_XXXX.p8`
   (solo se puede descargar una vez) y apunta el **Key ID** y el **Issuer ID** que aparecen en esa página.
5. **Tu Team ID**: developer.apple.com → Account → Membership details (10 letras y números).
6. **Guardar los 4 datos en GitHub** (nunca los pegues en un chat): en el repositorio moglabproyect →
   Settings → Secrets and variables → Actions → New repository secret:
   - `APPLE_TEAM_ID` → el Team ID
   - `ASC_KEY_ID` → el Key ID
   - `ASC_ISSUER_ID` → el Issuer ID
   - `ASC_KEY_P8` → abre el archivo .p8 con el Bloc de notas y pega todo su contenido

## Compilar y subir (cada vez que quieras una versión nueva)

GitHub → repositorio moglabproyect → pestaña **Actions** → «App iPhone» → **Run workflow**.
Tarda unos 15 minutos. Cuando termine en verde, la versión aparece en App Store Connect → TestFlight
(Apple tarda otros 5–30 minutos en procesarla).

Para probarla en tu iPhone: instala la app **TestFlight** de la App Store y añádete como probador interno
en App Store Connect → TestFlight.

Solo hace falta una versión nueva de la app si cambia algo de la propia app (icono, permisos, avisos).
Los cambios del juego llegan solos porque la app carga la web.

## Enviar a revisión

En App Store Connect, en la ficha de la app:
- **Capturas**: las de la carpeta `store-screenshots` (iPhone 6,9").
- **Política de privacidad**: https://worldmogbattle.pages.dev/mogwars/privacy.html
- **Clasificación por edad**: responde al cuestionario con sinceridad (hay anuncios de terceros).
- **Privacidad de la app**: datos de uso del juego no ligados a la identidad; si mantienes los anuncios,
  declara también «Datos de publicidad» usados por terceros.
- **Notas para el revisor** (en inglés), por ejemplo: «No login required. Tap MOG NOW, allow the camera and take a
  selfie: it is analysed on-device and never uploaded. The app adds fall reminders (local notifications) and haptics.»
