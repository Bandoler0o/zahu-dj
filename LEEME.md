# ZAHU DJ 1.5

Aplicación de escritorio para mezclar música y vídeo con dos platos (A y B), automix, karaoke y separación de pistas. Funciona en local con tus carpetas, en Windows y en Mac.

## Novedades de la 1.8

**Platos**
- **Brazo nuevo en forma de «S»,** como el de la foto del PLX:
  - recto al salir del pivote y doblado hacia el plato en el centro;
  - collar plateado, anillo del elevador y portacápsula plateado con su ángulo;
  - contrapeso con detalle y sombra difusa sobre el disco.
  - Se aplica a todos los estilos de plato.
- **Vinilo más real:** surcos más finos con relieve, zonas lisas entre canciones y bordes de entrada y salida.
- **Brillo del vinilo:** en abanico, como un foco sobre el disco, con una irisación muy leve.

**Ondas**
- Las **ondas de arriba** ahora se dibujan en **3 bandas**, como en los programas profesionales: graves en azul, medios en ámbar y agudos en blanco. Tienen relieve y marcan los picos.

**Separación con IA**
- **En segundo plano:** al cargar una canción, la IA la separa sola, con prioridad baja para no quitarle CPU a la música.
  - Al terminar, las 7 pistas quedan disponibles, guitarra y piano incluidos.
  - Si ya estabas usando el separador, cambia solo a las pistas de la IA.
  - Se guardan en disco, así que la segunda vez la canción está lista al momento.
- **Calidad máxima por defecto:** 2 pasadas y más solapamiento. La separación es más limpia, pero tarda el doble. Se puede cambiar a «Normal» en Ajustes → IA, donde también se desactiva la separación automática.

## Novedades de la 1.7

**AutoMix**
- **AutoMix en un solo plato.** En la barra del AutoMix eliges «A ↔ B», «Solo plato A» o «Solo plato B».
  - Con un solo plato, la siguiente canción se prepara por dentro y entra con su fundido en ese mismo plato. El otro plato queda libre para ti.
  - El plato del AutoMix se marca con un borde y la etiqueta AUTOMIX.
  - El doble clic y «Siguiente» también van a ese plato.
- **Fundido nuevo «Sincronizado al bombo»:** iguala el BPM, hace entrar la canción justo en un golpe y la mantiene cuadrada durante el fundido. A mitad, cambia los graves.
- **Tempo original:** tras la mezcla, la canción vuelve poco a poco a su velocidad.
- **Inicio de cada canción:** «Sin silencios» o «Desde el inicio», sin quitar nada.

**Vídeo**
- **El vídeo del otro plato ya no asoma por detrás:** solo se ve el que suena, y los dos solo durante el fundido.
- **Nuevo ajuste «Completo con fondo»** (por defecto): el vídeo se ve entero, sin cortar textos ni subtítulos, y los lados se rellenan con el mismo vídeo desenfocado.

**Separador de pistas**
- **Botón PISTAS arriba:** abre y cierra una ventana con una perilla de 0 a 100 % por pista y plato: voz, coros, batería, guitarra, bajo, piano y otros.
- Botones rápidos: Karaoke, Acapella, Sin batería, Solo ritmo, Todo e ✂ IA.
- **Batería en tiempo real:** el separador sin IA ya separa también la batería. En las pruebas, quita el bombo unos 15 dB y conserva la voz.
- Guitarra y piano por separado siguen necesitando la IA.

**Lista y biblioteca**
- **Preescucha:** un clic en una canción de la biblioteca o de la lista abre una barra con ▶/❚❚ y su onda. Tocando la onda saltas a ese punto.
- **⚙ en las pestañas de la lista:** eliges qué se ve (Sampler, Historial, tipo de fundido, duración, BPM, etc.). Tiene «Vista mínima» y «Verlo todo».
- **▣ Trabajo** (arriba): deja solo lo esencial a la vista. Vuelve a pulsarlo para verlo todo.

## Novedades de la 1.6.2 (menos CPU)
- Nuevo ajuste **Rendimiento de la interfaz**, en Ajustes → Sistema:
  - **Equilibrado** (por defecto): 30 imágenes por segundo;
  - **Máxima fluidez**: 60 imágenes por segundo;
  - **Ahorro**: 20 imágenes por segundo.
- Con Equilibrado, la interfaz gasta en torno a un tercio menos de CPU. El sonido no cambia, porque va aparte.
- **Mac con chip Apple (M1/M2/M3/M4):** si la app instalada es la versión Intel, que funciona a través de Rosetta, la app avisa y se pone en Ahorro. Hay que instalar el archivo **ZAHU-DJ-…-arm64.dmg**. A partir de ahora, la actualización automática ya descarga la versión arm64.

## Novedades de la 1.6.1 (menos memoria y sin cortes)
- Las canciones ya se reproducían por partes, según suenan, sin cargarse enteras. Lo que gastaba memoria era el **análisis**, que decodificaba el archivo entero. Ahora:
  - analiza a 22 kHz, con la mitad de memoria;
  - los vídeos de más de 160 MB no se analizan.
- Mientras suena música, el análisis automático va mucho más despacio y solo con archivos pequeños. Se para durante las mezclas.
- Los medidores de pistas solo calculan si el panel está abierto y el plato suena. Antes cargaban el audio aunque no se vieran.
- Los platos se dibujan como máximo a 2×, para usar menos memoria gráfica.
- La onda general vuelve a usar la imagen ya calculada. Así no se genera basura en cada fotograma.

## Novedades de la 1.6

**Platos**
- Nuevo plato **Profesional DD-1**, inspirado en un tocadiscos de tracción directa. Tiene ZAHU en lugar de la marca original. Todos sus mandos funcionan:
  - START/STOP y encendido;
  - 33 y 45 rpm;
  - TEMPO RANGE ±8, ±16 y ±50;
  - RESET del tempo y deslizador de tempo con escala.
- Todos los platos se integran en su caja: al cambiar el color de fondo cambia también el fondo que los rodea, no el plato. Se dibujan a la máxima resolución.
- En el **Negro ZAHU TP**:
  - el brazo queda como en la foto;
  - solo se enciende la luz estroboscópica del plato que suena, en un haz suave hacia el plato;
  - el ZAHU es más grande y brilla en el color que elijas.
- **Color del vinilo** en Ajustes: negro, oro, plata, acero y más.
- El centro del disco muestra el nombre del archivo. Es una imagen fija y ligera que no da tirones.
- Abrir el desplegable de pistas ya no hace desaparecer el plato: el panel flota encima.

**Sonido**
- Mando **RUIDO** (0–100 %, 70 % por defecto) en cada canal de la mesa.
- Separación en **7 pistas** con IA: voz, coros, batería, guitarra, bajo, piano y otros. Así se puede cantar sin la voz principal. El modelo `htdemucs_6s` es el recomendado.
- Nuevo **limitador transparente con anticipación**: baja el volumen justo antes del pico, sin distorsión.
- Nuevo perfil de sonido **Cálido y dulce**: natural, con un toque cálido y sin brillo áspero.
- El botón **🎛 Plugins** está dentro de la mesa y abre su propia ventana.
- Los medidores de cada canal muestran una **escala en dB** y el pico en dB al lado.

**Pantalla y vídeo**
- El vídeo se ajusta solo a la ventana.
- En modo Música, la pantalla muestra **ondas visuales del sonido**. En Karaoke (voz quitada y letra activa) muestra **solo la letra**.
- La onda general de arriba se dibuja con los **picos reales** de la canción y va sincronizada.
- El botón **💬 Texto** abre y cierra una ventana para el texto y el logo del vídeo, con:
  - todas las fuentes del sistema, grosor y cursiva;
  - alineación, contorno, y color y opacidad de la franja.

**Biblioteca y lista**
- **Doble clic** en una canción: entra como siguiente en la lista, hace fundido y suena.
- Selección con el teclado:
  - ↑/↓ y Re Pág/Av Pág;
  - Mayús para ampliar la selección;
  - Ctrl/Cmd+A para seleccionarlas todas;
  - Esc para quitar la selección.
- La lista muestra la **carátula** y un botón 🎧 de **preescucha**. La preescucha se para al pulsar otra canción.
- **Análisis automático en segundo plano** de las canciones sin analizar. No toca lo que suena y guarda los resultados.
- Clic derecho en una canción → **Cambiar título y artista**:
  - en MP3, se escribe dentro del archivo y se conserva la carátula;
  - en los demás formatos, se renombra el archivo a «Artista - Título».

**Interfaz y sesiones**
- Todas las ventanas **se mueven** arrastrando su título. Con doble clic en el título vuelven a su sitio.
- Los desplegables se abren y se cierran despacio.
- En **Ajustes → Audio** se pueden quitar de la mesa Masterización, Igualar volumen, AutoMix, Sonido y Curva. Siguen funcionando desde Ajustes.
- Tamaño y tipo de letra de la interfaz.
- **🎨 Personalizar la interfaz**: colores de fondo, paneles, texto, botones, faders y perillas, y tipo de plato. Trae estilos rápidos.
- Los logos llevan el texto **ZAHU DJ**, y la app se abre con el logo elegido.
- **Al abrir**, la app pregunta si continuar, empezar una sesión nueva o abrir una sesión guardada.
- **Al cerrar**, pregunta si guardar la sesión.
- Las dos preguntas se pueden desactivar en Ajustes → Sistema.

## Novedades de la 1.5
- **Platos:**
  - nuevo giradiscos negro **ZAHU TP**, con logo Z ZAHU y luces estroboscópicas que iluminan los puntos del plato al girar;
  - el estilo se elige en Ajustes → Platos y aspecto y se aplica igual a los dos platos;
  - surcos del vinilo mucho más visibles;
  - fondos metálicos para los platos (aluminio, acero, titanio, carbono, oro, cobre, azul, rojo o un color liso);
  - los platos se hacen más grandes o más pequeños arrastrando los lados del recuadro central.
- **Centro:**
  - en la interfaz clásica, **📺 VÍDEO** muestra el vídeo dentro del recuadro central, con un **master resumido** debajo (canción, tiempos, BPM, ⏮ ▶ ⏭ y nivel) en lugar de la mesa de mezclas, y **🎚 MESA** vuelve a mostrarla;
  - con ⧉ el vídeo pasa a ser una ventana flotante.
- **Ondas de arriba:**
  - **〰 ONDAS** las muestra u oculta;
  - su altura se cambia arrastrando el borde inferior.
- **Karaoke:**
  - exportar a vídeo (Ajustes → Karaoke);
  - las letras se guardan en **Documentos/ZAHU DJ/Letras** y se cargan solas;
  - imagen de fondo;
  - todas las fuentes del sistema;
  - letras en **3D** con materiales: oro, plata, cromo, neón, fuego, hielo, madera, arcoíris y cristal.
- **Biblioteca:**
  - doble clic en una canción la carga en el plato libre y entra con un fundido;
  - **☑ Seleccionar por…** elige muchos archivos a la vez por tipo, formato, fecha, BPM, duración, tamaño, tono o reproducciones;
  - **＋** crea una lista sin nombre que solo se guarda si le pones nombre con ✎.
- **Sonido:**
  - modo de **máxima estabilidad** por defecto;
  - botón **🔇 RUIDO** en cada plato y en el micrófono;
  - nivel de VOL. IGUAL de −12 a +12 dB;
  - medidores de cada pista separada;
  - los plugins se configuran en Ajustes.
- **Sistema:**
  - el ordenador no entra en reposo mientras suena;
  - la app se recupera sola si algo falla y recuerda el tamaño de la ventana;
  - medidor de **CPU** arriba;
  - **✎ Diseño** para ajustarlo todo con el ratón y guardarlo, y **valores de fábrica**;
  - 5 logos a elegir o uno propio;
  - texto y logo del vídeo en Ajustes;
  - sesiones también en **Documentos/ZAHU DJ/Sesiones**;
  - actualización **automática** opcional, que se instala al cerrar.

## Novedades de la 1.4
- **1.4.3 · Mac se actualiza solo:** cuando hay versión nueva, ZAHU DJ la descarga, se cierra, se cambia por la nueva y se vuelve a abrir. ZAHU DJ tiene que estar en la carpeta **Aplicaciones**; si no, se abre el .dmg como antes.
- **1.4.2 · Karaoke mejorado:**
  - **Mejor sincronía:** descuenta el retraso con el que el sonido llega a los altavoces, y el relleno avanza según las sílabas de cada palabra.
  - Al transcribir con IA, primero separa la voz, así la escucha sin la música; los tiempos y las palabras salen mucho más precisos.
  - **🎯 Sincronizar mi letra con IA:** pegas la letra correcta y la IA pone cada palabra en su sitio.
  - **Editor de letra y tiempos** (📝 → Editar letra y tiempos):
    - cambia texto y tiempos de cada línea; ▶ escucha esa línea y ⏱ pone la hora actual;
    - −/+ mueve una línea 0,1 s y el Desfase mueve toda la letra;
    - marca con Espacio el inicio de cada línea o cada palabra;
    - vista previa en directo.
  - **🎨 Estilo del karaoke:** fuente (también un archivo de fuente propio), tamaño, grosor, mayúsculas, cursiva, espaciado, colores de lo cantado y por cantar, contorno, brillo, fondo, posición, líneas a la vez, alineación, tipo de relleno, palabra que se agranda y cuenta atrás. Incluye estilos rápidos y un ajuste de retraso para altavoces Bluetooth.
  - **🎤 Quitar la voz:** con ✂ IA ahora quita también los coros y la reverberación de la voz. Sin IA la baja todo lo posible, pero no puede quitarla del todo.
- **1.4.1 · Actualizaciones automáticas:** al abrir, ZAHU DJ comprueba si hay una versión nueva en GitHub y pregunta si quieres instalarla. No hace falta volver a la página de descargas.
  - En **Windows (instalador)** la descarga y abre el instalador; se instala encima de la anterior.
  - En **Mac** descarga el .dmg y lo abre: arrastra ZAHU DJ a Aplicaciones y elige «Reemplazar».
  - En la versión **portable** deja la nueva en Descargas.
  
  Tus ajustes, listas y sesiones se conservan. También puedes comprobarlo a mano en Ajustes → Platos y aspecto → Buscar actualizaciones.
- **Interfaz clásica** (botón **🎛 Clásica** arriba, o Ajustes → Platos y aspecto). Tiene:
  - arriba, las ondas de los dos platos, con zoom 1–4; arrastrando sobre una onda te mueves por esa canción;
  - pantallas azules en cada plato con tiempo, tiempo restante, CUE 1, nivel, ganancia y tono;
  - bucles de 1/32 a 128 tiempos, y bucle manual con IN, OUT y SALIR;
  - CUES 1–4, efecto del plato (eco, flanger, filtro barrido, repetición o freno) y deslizador de ganancia;
  - giradiscos con brazo y pitch al lado;
  - en el centro, una mesa de mezclas: micro y talk over, dinámica del master, auriculares (CUE ↔ MASTER y volumen), dos canales con EQ, contador de BPM, botón CUE y fader, master con vúmetro L/R y EQ, y unidad de efectos (eco, eco dub, reverb o flanger, en el canal 1, el canal 2 o el master).
  
  Todo funciona. **📺 VÍDEO** muestra u oculta el vídeo en una ventana que puedes mover y cambiar de tamaño (⤢ = grande). Se recuerda en cada modo: en Música viene oculto y en Vídeo, visible.
- **Sonido natural** (nuevo selector 🎧 junto a la masterización), que ahora es el modo por defecto. Iguala el volumen entre canciones sin comprimir ni limitar cada plato, así que el sonido queda limpio y con su dinámica original. «Volumen estable» añade una compresión suave y «Club» suma además la masterización.
- **Limpieza IA** en cada plato (dentro de ✂ SEPARACIÓN VOZ / INSTRUMENTOS). Quita el siseo, el ruido de fondo y el brillo metálico de las canciones hechas o separadas con IA. Con 0 el sonido es el original.
- **Separador de voz mejorado:**
  - **Sin IA:** las máscaras están suavizadas y centradas en la banda de la voz. La batería y los golpes ya no se cuelan como «voz», y al quitar la voz se elimina más.
  - **Con IA (✂ IA):** usa el modelo de alta calidad **htdemucs_ft** y después una limpieza que quita los restos de voz que se cuelan en los instrumentos (y al revés). Las pistas limpias siguen sumando exactamente la canción original. Se puede elegir modelo rápido o de alta calidad en Ajustes → IA. Las canciones que ya separaste antes se vuelven a separar una vez con el modelo nuevo.
  - Las pistas IA se mantienen sincronizadas sin saltos ni chasquidos.
- Los **vúmetros de aguja** de la interfaz moderna se pliegan con **▾ VÚMETROS** (desde la 1.3.2). En la interfaz clásica no tapan nada: se usan vúmetros LED.

## Novedades de la 1.3
- **Modo Vídeo:** el vídeo vuelve a verse grande en el centro. El mezclador se pliega solo; con el botón 🎚 se muestra u oculta.
- **Modo Música:** no se muestra vídeo. El centro funciona como la pantalla de una controladora, con las ondas ampliadas de los dos platos desplazándose, la carátula, el BPM, el tono, el tiempo que queda y lo que viene a continuación en la lista.
- **⧉ Pantalla externa** como en la 1.1, con el botón a la vista. Si un vídeo no llega a la ventana, se dibuja directamente para que nunca se quede en negro.
- **Platos tipo jog**, como la controladora de la foto: tapa negra, aro plateado, aro moleteado y LEDs que marcan el progreso. El **FILTRO** y el **TONO** están sobre cada plato. El giradiscos con brazo sigue disponible en Ajustes → Platos y aspecto.
- **💾 Sesiones:** guardar, guardar como, abrir, exportar a archivo `.zahu` e importar.
- Al abrir la aplicación, las canciones reproducidas vuelven a su color original.
- **1.3.1:** la vista de la próxima mezcla está ahora en la barra superior, junto a REC y Ajustes, para que la lista de reproducción se vea entera.
- **1.3.2:** los vúmetros de aguja se pliegan con el botón **▾ VÚMETROS** del mezclador. Al plegarlos, el mezclador se compacta y el vídeo se ve casi el doble de grande. En modo Vídeo vienen plegados de serie; se recuerda por modo.

## Novedades de la 1.2
- **Aspecto de mesa real:** chasis con biseles y tornillos, platos grandes con el tempo en el borde y pads de goma iluminados (modos **HOT CUE**, **AUTO LOOP**, **ROLL** y **SAMPLER**), como una controladora.
- **Mezclador central:** canales A y B con perillas, faders con tapa de aluminio y vúmetros LED estéreo con marca de pico.
- **Master:** vúmetros de **aguja** (izquierdo, derecho y compresión), perilla de **ganancia general de −15 a +15 dB** para todas las canciones, **compresor** y **limitador**, más graves, medios y agudos.
- **Perillas 3D** con falda, cuerpo moleteado y tapa de aluminio.
- **Brazo plateado brillante** y discos con el nombre **ZAHU DJ**. En Ajustes se cambian los colores de los discos, de las luces y del nombre.
- **🎛 Plugins del master:** 4 ranuras con compresor de bus, maximizador, ecualizador paramétrico, realce de graves, excitador, reverb, delay al ritmo, chorus, flanger e imagen estéreo.
- **Todo se guarda al cerrar:** canciones cargadas, posición, perillas, faders, plugins y ajustes. Al abrir, todo vuelve igual y las canciones reproducidas recuperan su color original.
- **Más rápido:** el análisis, las carátulas y el escaneo de carpetas se guardan en el disco, así que la segunda vez cargan al instante. Los discos giran más fluido.
- **Inicio y final** guardados para siempre, también al moverlos desde la vista de mezcla.
- **Automix con vista de la próxima mezcla:** se ve el final de la canción que sale y el principio de la que entra, con la zona de fusión. Se arrastra para decidir dónde sale y dónde entra, y cada mezcla puede tener su propio tipo y duración. El crossfader se mueve durante toda la fusión y el tempo vuelve a 0 después.
- **Biblioteca:** columnas que se mueven arrastrándolas y columnas nuevas (álbum, género, año, tamaño, volumen, veces reproducida, carpeta, ruta). La **fecha** es por defecto la de la **carpeta** que contiene el archivo, y se puede cambiar en Ajustes.
- **Separación desplegable** para ganar espacio, y un **divisor arrastrable** entre la mesa y la biblioteca.
- **Texto en pantalla con logo** (PNG, JPG, SVG, GIF animado o WEBP) en la posición y el tamaño que quieras.
- **Ajustes en pestañas:** audio, mezcla y automix, platos y aspecto, biblioteca, IA y atajos.
- Logo nuevo con el nombre de la aplicación.

## Novedades de la 1.1
- **Tono:** perilla de −10 a +10 semitonos que muestra la nota resultante, botón **♪=** para igualar el tono al otro plato y selector **🎼** para poner todas las canciones en el mismo tono (o igual al otro plato).
- **🔊 Volumen igual:** iguala el volumen entre canciones (análisis de sonoridad) y lo mantiene estable durante toda la canción, con compresor y limitador por plato y control automático lento del master.
- **Master:** perillas de graves, medios y agudos, y **masterización** con tres modos (Natural, Club/Fiesta y Radio). Usa compresión multibanda, compresor de cola, ecualización de tono, excitador de brillo y amplitud estéreo, más un limitador final.
- **Platos:** brazo en S con codo, contrapeso y cápsula, luz de color a elegir (Ajustes → Luces) y la **carátula** del archivo girando en el disco. La carátula sale del MP3, FLAC o M4A, o de un `cover.jpg`/`folder.jpg` de la carpeta. En los vídeos se ve la propia imagen.
- **Ondas en color:** graves en rojo, medios en verde y agudos en azul, con picos máximos y mínimos y marcas rojas donde el audio satura. El inicio (verde) y el final (rojo) se **arrastran con el ratón**. Con doble clic en la onda, o con ✎ en la lista o la biblioteca, se abre un editor grande con escucha previa.
- **Vídeo más fluido** (capas nativas por hardware), modo **Rellenar pantalla / Vídeo completo** y ventana externa más ligera.
- **💬 Texto en pantalla:** se elige en qué pantalla aparece, la posición, el tamaño, el color y si se desplaza como una marquesina.
- **Separador de voz sin IA mejorado:** ahora trabaja por frecuencias y quita la voz principal centrada. Para separar la batería, el bajo y los instrumentos con calidad profesional, usa **✂ IA** (Ajustes → ⬇ Instalar IA).
- **Biblioteca:** muestra todos los archivos de la carpeta sin límite. El botón **⚡ Analizar** detecta BPM, tono, volumen, título y artista. El botón **🎧** hace escucha previa por los auriculares (elígelos en Ajustes).
- **Historial por sesiones:** cada vez que abres ZAHU DJ se crea una sesión hasta que la cierras. Se puede convertir en lista o exportar a Excel (CSV).
- **Listas:** muestran a la vista el total de canciones y la duración total y la restante.
- **Vúmetros estéreo** (izquierdo y derecho) en cada plato, logo nuevo y un aspecto más realista.

---

## 1. Conseguir el ejecutable (.exe / .dmg)

### Opción A — Automática con GitHub (recomendada, no instalas nada)
1. Crea un repositorio nuevo en GitHub (puede ser privado) y sube **todo el contenido de esta carpeta**, incluida la carpeta oculta `.github`.
2. Entra en la pestaña **Actions** del repositorio. El proceso «Construir ZAHU DJ (Windows y Mac)» se lanza solo en cada subida a `main`, o puedes lanzarlo a mano con **Run workflow**.
3. Cuando termine (unos 5–10 min), abre la ejecución y descarga los **Artifacts**:
   - `ZAHU-DJ-Windows` → `ZAHU-DJ-Instalador-1.0.0.exe` y `ZAHU-DJ-Portable-1.0.0.exe` (este no necesita instalación).
   - `ZAHU-DJ-Mac` → `.dmg` para Mac con chip Apple (arm64) y para Mac Intel (x64).

### Opción B — En tu propio ordenador
1. Instala **Node.js LTS** desde https://nodejs.org
2. **Windows:** doble clic en `Construir-Windows.bat`. El instalador aparece en la carpeta `dist`.
   **Mac:** doble clic en `Construir-Mac.command` (si no se abre: clic derecho → Abrir).
3. Para probarla sin crear el instalador: `Probar-sin-instalar-Windows.bat` o `npm install && npm start`.

### Aviso de seguridad la primera vez
La app no está firmada con un certificado de pago, así que el sistema avisará la primera vez que la abras:
- **Windows (SmartScreen):** «Más información» → «Ejecutar de todas formas».
- **Mac:** clic derecho sobre la app → **Abrir**. Si dice que está «dañada», abre Terminal y ejecuta:
  `xattr -cr "/Applications/ZAHU DJ.app"`

---

## 2. Qué hace

| Zona | Funciones |
|---|---|
| **Platos A y B** | Vinilo que gira al ritmo de la canción, con brazo y aguja que avanzan según el progreso. Si arrastras el disco, buscas dentro de la pista. Forma de onda en colores (clic para saltar). Botones CUE, ▶/❚❚, ⏮, ⏭, SYNC, expulsar y 4 hotcues. |
| **Tempo y tono** | Fader de tempo con rangos de ±8, ±16 y ±50 %, botones ▲▼ para ajustar el ritmo al vuelo, detección automática de BPM y tonalidad (con notación Camelot). Mando TONO de −12 a +12 semitonos y 🔒 TONO para cambiar el tempo sin alterar el tono. |
| **Ecualizador** | Mandos de GRAVES, MEDIOS y AGUDOS en porcentaje (0 % = corte total, 100 % = plano, 200 % = +12 dB), además de GANANCIA, FILTRO (paso bajo / paso alto) y ECO al ritmo. |
| **Inicio / final** | **IN** marca dónde empieza la canción y **OUT** dónde termina, aunque el archivo sea más largo. Las marcas se guardan para la próxima vez y el automix las respeta. ⟲ las borra. También puede recortar los silencios automáticamente (en Ajustes). |
| **Separación de pistas** | Deslizadores de Voz, Coros, Batería, Bajo e Instrumentos, más 🎤 para quitar la voz. *Sin IA* es una aproximación (centro/laterales del estéreo y bandas de frecuencia). Con **✂ IA** la separación es real (ver punto 3). |
| **Karaoke** | Letras iluminadas palabra a palabra al ritmo de la canción, en la pantalla central y en la salida de vídeo. LETRA → transcribir con IA, cargar un `.lrc` o escribir la letra y sincronizarla pulsando Espacio. |
| **Vídeo** | Modo **Música / Vídeo**. Los vídeos se mezclan con el crossfader. **⧉ Desacoplar** abre la salida en otra ventana: arrástrala a la otra pantalla y haz doble clic para ponerla en pantalla completa. Si el plato solo tiene audio, la salida muestra un visualizador. |
| **Mezclador** | Crossfader con curva suave o de corte, MASTER, vúmetros, micrófono con TALK (baja la música mientras hablas) y **REC** para grabar la mezcla (solo audio o audio + vídeo). |
| **Biblioteca** | Tus carpetas en árbol. Busca por título, artista o nombre de archivo, filtra por fechas (desde / hasta) y ordena por fecha, BPM, tono o duración. Puedes arrastrar archivos o carpetas desde el escritorio. Doble clic carga en el plato libre. |
| **Listas** | Listas con nombre que se guardan solas: crear, renombrar, duplicar, borrar y exportar a M3U. Muestran el tiempo total y el restante en h / min / s. Las reproducidas cambian de color, la que suena se ve en verde y la siguiente en dorado. Se reordenan arrastrando y 🔀 mezcla al azar las pendientes. |
| **Automix** | **AUTO** mezcla la lista sola de A a B con el tipo de transición elegido (Fundido, Filtro, Cambio de graves, Eco de salida, Bajar y subir, Corte seco) y la duración que marques (1–20 s). Puede igualar los BPM. ⏭ Siguiente mezcla ya y doble clic en la lista salta a esa canción. |
| **Sampler** | 8 pads (bocina, sirena, láser…). Arrastra tu propio audio a un pad para cambiar su sonido. Teclas F1–F8. |
| **Ajustes** | Tarjeta de sonido de salida y de entrada (micrófono), opciones del automix, IA y atajos de teclado. |

---

## 3. IA opcional: separación real de instrumentos y letras automáticas

Hay dos funciones que usan modelos de IA gratuitos que funcionan **en tu ordenador, sin internet** (una vez descargados):
- **✂ IA** (Demucs) separa la canción en voz, batería, bajo y resto de instrumentos. Además, ZAHU DJ divide la voz en *voz principal* y *coros*.
- **LETRA → Transcribir con IA** (Whisper) saca la letra con el tiempo de cada palabra y la guarda como `.lrc` junto a la canción.

Instalación en **Windows** (una sola vez):
1. Instala **Python 3.10 o superior** desde https://python.org y marca «Add Python to PATH».
2. Instala **ffmpeg** con `winget install ffmpeg`.
3. Abre una terminal y ejecuta: `pip install demucs openai-whisper`
4. En ZAHU DJ, ve a **⚙ Ajustes → Comprobar IA**. El comando de Python es `python`.

**Atajo:** con Python y ffmpeg ya instalados, pulsa **⚙ Ajustes → ⬇ Instalar IA** y ZAHU DJ crea la carpeta `zahu-ia` e instala todo solo.

Instalación en **Mac** (una sola vez, en la app Terminal):
1. Instala Homebrew (si no lo tienes):
   `/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"`
2. Instala Python y ffmpeg: `brew install python@3.11 ffmpeg`
3. Crea un entorno propio para la IA e instálala dentro:
   ```
   /opt/homebrew/bin/python3.11 -m venv ~/zahu-ia
   ~/zahu-ia/bin/pip install demucs openai-whisper
   ```
   (En un Mac Intel cambia `/opt/homebrew` por `/usr/local`.)
4. En ZAHU DJ, ve a **⚙ Ajustes**, pon como comando de Python `~/zahu-ia/bin/python` y pulsa **Comprobar IA**.

Tiempos orientativos: separar una canción tarda entre 1 y 3 minutos con procesador (mucho menos con una tarjeta gráfica NVIDIA). La primera vez se descargan los modelos. Las pistas separadas se guardan en caché, así que la segunda vez es instantáneo.

---

## 4. Atajos de teclado
`Espacio` play/pausa · `Z`/`M` play A/B · `X`/`N` CUE A/B · `1-4` hotcues A · `7-0` hotcues B (Mayús + número = borrar) · `←`/`→` crossfader · `Ctrl+F` buscar · `Intro` añadir la selección a la lista · `F1-F8` sampler.

## 5. Dónde se guardan tus datos
Las listas, las marcas IN/OUT, los hotcues, el historial y las letras se guardan dentro del perfil de la app (en Windows `%APPDATA%\ZAHU DJ`, en Mac `~/Library/Application Support/ZAHU DJ`). Tus archivos de música **no se modifican**: solo se añade el `.lrc` si activas esa opción.

## 6. Formatos
Audio: MP3, WAV, FLAC, M4A/AAC, OGG/OPUS, AIFF. Vídeo: MP4 (H.264), WebM y MOV. MKV y AVI dependen del códec que lleve el archivo.
