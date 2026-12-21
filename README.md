# MechWarrior: Destiny (no oficial) para Foundry VTT

Sistema de juego **no oficial** y gratuito para jugar a **MechWarrior: Destiny** (el rol narrativo con
el Cue System) en Foundry VTT v14. Automatiza las tiradas y la contabilidad; las reglas, los
personajes de ejemplo y el hardware están en el libro, que necesitas para jugar.

> BattleTech, MechWarrior, MechWarrior: Destiny, BattleMech y 'Mech son marcas registradas de
> The Topps Company, Inc. Catalyst Game Labs es marca de InMediaRes Productions, LLC.
> Este proyecto no está afiliado ni respaldado por ellas y no incluye textos ni tablas del libro.

## Qué incluye (v0.3.0)

- **Personajes y PNJ**: atributos (FUE, REF, INT, VOL, CAR, EDG), habilidades con su atributo,
  rasgos, módulos de vida, Cues, inventario, armas personales y armadura.
- **Monitor de condición** Físico y de Fatiga (casillas tachadas según FUE/VOL, modificadores de
  herida, Tambaleante, KIA y K.O., chequeos de CON).
- **Tests**: 2D6 + habilidad + atributo contra 2D6/3D6/4D6 (Fácil/Media/Difícil), Tests sin
  entrenamiento y Tests de atributos. Un 2 natural siempre falla.
- **Edge**: botones en el chat para repetir tus dados o los del rival (una vez por tirada).
- **Plot Points**: 3 por jugador al empezar la sesión (máximo 5), reserva del DJ y botón
  "Nueva sesión" en la pestaña de Actores.
- **Combate personal**: ataque contra REF+REF, alcances Cerca/Próxima/Lejos (calculados por la
  distancia entre tokens), armadura con reducción por tipo de arma, daño de Fatiga.
- **Hardware** ('Mechs, vehículos de combate, cazas aeroespaciales y vehículos personales):
  diagrama de Armadura y Estructura, arma principal y grupos de armas, calor, movimiento.
- **Combate a escala 'Mech**: Gunnery + REF contra Pilotaje + REF con alcance, velocidad, calor,
  salto y terreno; localización de impactos, dados de misil, impactos en la cabeza (roce o Plot
  Point), transferencia de daño, críticos, explosiones de munición, daño al piloto y CON.
- **Ataques físicos** (puñetazo, patada, hacha, empujón, carga, muerte desde arriba, embestida).
- **Fin de narración**: disipar calor, apagado y reinicio, explosión de munición por calor.
- **Importador .mtf**: convierte 'Mechs de MegaMek a Hardware de Destiny con las reglas de
  conversión del libro (movimiento, disipación, Armadura y Estructura, arma principal y grupos de
  armas con daño, misiles, calor y perfil de alcance). Guarda también la ficha de Total Warfare.
- **Modo Total Warfare / Alpha Strike** (Tabletop Integration): Gunnery, Pilotaje y Skill AS
  calculados del personaje, Plot Points de TW, daño al piloto y Consciencia, Special Pilot
  Abilities con presupuesto de CP, Battle XP, acciones post-batalla, Fama, medallas y vuelta a
  Destiny (XP y daño). En la unidad: ficha de TW editable y tiradas de ataque (con modificadores
  y SPAs), impactos en racimo, localización, críticos, Pilotaje, calor y disipación.
- Español e inglés.

## Cómo se juega en Foundry

1. Crea un **Personaje** y rellena atributos, habilidades (Gunnery y Pilotaje con su especialidad:
   BattleMech, vehículo o caza), armas y armadura.
2. Crea un **Hardware**, copia de la hoja del libro la Armadura y Estructura de cada localización y
   añade el arma principal y los grupos de armas. Elige el piloto en la cabecera.
3. Para atacar, marca un token como objetivo (tecla T) y pulsa el arma. El alcance se calcula
   por las casillas entre tokens (puedes cambiarlo). En la tarjeta del chat aparecen el resultado,
   los botones de Edge y el botón para aplicar el daño.
4. Al terminar la narración de una unidad pulsa **Fin de narración** para enfriar y resolver el calor.

### Importar 'Mechs (.mtf)

En la pestaña de Actores pulsa **Importar .mtf** y elige uno o varios archivos `.mtf` de MegaMek
(carpeta `data/mekfiles` de MegaMek o mm-data). Revisa el resultado con el libro: el daño y el calor
siguen las fórmulas de conversión; los perfiles de alcance y el arma principal son una propuesta.

### Batallas con Total Warfare

En la pestaña **Total Warfare** del personaje están sus valores de TW/AS, las SPAs, el daño al
piloto y lo de después de la batalla. Empieza la batalla con el botón **Empezar batalla TW** de la pestaña de Actores
(da los Plot Points de TW). La pestaña **Total Warfare** de la unidad tiene su ficha de TW y las
tiradas. No es un motor completo de Total Warfare: el tablero, el movimiento y la línea de visión
se llevan como siempre.

## Instalar

En Foundry o The Forge, instala un sistema con esta URL de manifiesto:

`https://github.com/IonaAtt/mechwarrior-destiny-foundry/releases/latest/download/system.json`

> Si tenías instalado el antiguo sistema "BattleTech (no oficial)", desinstálalo: este es otro sistema
> (id `mechwarrior-destiny-unofficial`) y sus mundos no son compatibles.

## Publicar una versión nueva

Cambia `version` en `system.json` y súbelo a `main`. La acción de GitHub crea la versión con el zip.

## Desarrollo

- `node --test tests/*.test.mjs`: pruebas de las reglas (no hace falta Foundry).
- La lógica de reglas está en `module/rules/` sin dependencias de Foundry.

## Licencia

Código bajo GPL-3.0-or-later (ver `LICENSE`).

`data/equipment.json` procede del catálogo de equipo de MegaMek (vía MekBay) y se distribuye bajo
CC BY-NC-SA 4.0: uso no comercial, con atribución a MegaMek. Los resúmenes de las SPAs están
escritos con palabras propias y remiten a las páginas del libro.
